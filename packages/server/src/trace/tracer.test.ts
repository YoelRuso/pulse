// El correlador con la arquitectura de ejemplo (EventBridge → SNS → SQS con DLQ → Lambda, más
// S3 y Scheduler hacia la cola de avisos), en otra cuenta y región para no dar nada por hecho.
import type { Graph, Hop } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { eventBody, snsBody } from './testBodies.js';
import type { LambdaInvocation } from './lambdaLogs.js';
import type { PeekedMessage } from './peek.js';
import type { SpiedMessage } from '../spies/manager.js';
import { Tracer } from './tracer.js';

const arn = (service: string, resource: string) =>
  `arn:aws:${service}:eu-south-2:123456789012:${resource}`;
const BUS = arn('events', 'event-bus/default');
const TOPIC = arn('sns', 'pedidos');
const ORDERS = arn('sqs', 'pedidos-cola');
const DLQ = arn('sqs', 'pedidos-dlq');
const NOTIF = arn('sqs', 'avisos');
const FN = arn('lambda', 'function:procesar');
const BUCKET = 'arn:aws:s3:::recibos';
const SCHEDULE = arn('scheduler', 'schedule/default/nocturno');

const node = (id: string, kind: Graph['nodes'][number]['kind']) => ({ id, kind, label: id });
const edge = (source: string, target: string) => ({
  id: `${source}->${target}`,
  source,
  target,
  origin: 'discovered' as const,
});

const GRAPH: Graph = {
  nodes: [
    node(BUS, 'eventbus'),
    node(TOPIC, 'topic'),
    node(ORDERS, 'queue'),
    node(DLQ, 'queue'),
    node(NOTIF, 'queue'),
    node(FN, 'lambda'),
    node(BUCKET, 'bucket'),
    node(SCHEDULE, 'schedule'),
  ],
  edges: [
    edge(BUS, TOPIC),
    edge(TOPIC, ORDERS),
    edge(TOPIC, NOTIF),
    edge(ORDERS, FN),
    edge(ORDERS, DLQ),
    edge(FN, DLQ),
    edge(BUCKET, NOTIF),
    edge(SCHEDULE, NOTIF),
  ],
};

const SENT = '2026-12-07T10:00:00.050Z';
const msg = (
  queue: string,
  messageId: string,
  body: string,
  extra: Partial<PeekedMessage> = {},
) => ({
  queue,
  messageId,
  body,
  sentAt: SENT,
  receiveCount: 0,
  ...extra,
});

const ORDER = '{"orderId":"1","correlationId":"corr-1"}';
const path = (hops: readonly Hop[]) => hops.map((h) => [h.from, h.to, h.status, h.evidence]);

describe('Tracer', () => {
  it('un mensaje de SNS en una cola es un salto visto, agrupado por su correlación', () => {
    const tracer = new Tracer();
    const [execution] = tracer.ingest([msg(NOTIF, 'm1', snsBody(ORDER))], GRAPH);
    expect(execution).toMatchObject({ id: 'corr-1', correlationId: 'corr-1' });
    expect(path(execution!.hops)).toEqual([[TOPIC, NOTIF, 'ok', 'observed']]);
    expect(execution!.hops[0]).toMatchObject({
      transport: 'SNS → SQS',
      at: SENT,
      message: { orderId: '1', correlationId: 'corr-1' },
    });
  });

  it('un mensaje que sigue en la cola no se cuenta dos veces', () => {
    const tracer = new Tracer();
    const first = [msg(NOTIF, 'm1', snsBody(ORDER))];
    expect(tracer.ingest(first, GRAPH)).toHaveLength(1);
    expect(tracer.ingest(first, GRAPH)).toEqual([]);
  });

  it('en la DLQ reconstruye el fallo: tópico → cola → Lambda (error) → DLQ', () => {
    const tracer = new Tracer();
    const body = snsBody(JSON.stringify(eventBody({ orderId: '1', correlationId: 'corr-1' })));
    const [execution] = tracer.ingest(
      [msg(DLQ, 'd1', body, { deadLetterSource: ORDERS, receiveCount: 3 })],
      GRAPH,
    );
    expect(path(execution!.hops)).toEqual([
      // El evento no dice su bus: el grafo solo tiene uno que entregue al tópico.
      [BUS, TOPIC, 'ok', 'inferred'],
      // El sobre nombra el tópico y la DLQ nombra la cola: los dos están en el mensaje.
      [TOPIC, ORDERS, 'ok', 'observed'],
      [ORDERS, FN, 'error', 'inferred'],
      [ORDERS, DLQ, 'dlq', 'observed'],
    ]);
    expect(execution!.hops[2]!.transport).toBe('SQS → Lambda (3 intentos)');
    expect(execution!.hops[3]!.transport).toBe('SQS → DLQ');
  });

  it('las copias de un mismo mensaje en dos colas forman una sola ejecución', () => {
    const tracer = new Tracer();
    // Sin correlación en el cuerpo: las une el MessageId del sobre de SNS.
    const body = snsBody('{"orderId":"1"}');
    tracer.ingest([msg(NOTIF, 'a', body)], GRAPH);
    const [execution] = tracer.ingest(
      [msg(NOTIF, 'a', body), msg(DLQ, 'b', body, { deadLetterSource: ORDERS })],
      GRAPH,
    );
    expect(execution!.id).toBe('sns:sns-1');
    expect(tracer.list()).toHaveLength(1);
    expect(path(execution!.hops).map(([from, to]) => [from, to])).toEqual([
      [TOPIC, NOTIF],
      [TOPIC, ORDERS],
      [ORDERS, FN],
      [ORDERS, DLQ],
    ]);
  });

  it('S3 nombra su bucket; un cuerpo propio solo se explica si la cola tiene un único origen', () => {
    const tracer = new Tracer();
    const s3 = JSON.stringify({
      Records: [
        {
          eventSource: 'aws:s3',
          eventName: 'ObjectCreated:Put',
          s3: { bucket: { name: 'recibos' }, object: { key: 'r.json' } },
        },
      ],
    });
    const [fromS3] = tracer.ingest([msg(NOTIF, 's', s3)], GRAPH);
    expect(path(fromS3!.hops)).toEqual([[BUCKET, NOTIF, 'ok', 'observed']]);
    expect(fromS3!.hops[0]!.event).toBe('ObjectCreated:Put');

    // A la cola de avisos le llega de tres sitios: el informe nocturno no se puede atribuir.
    expect(tracer.ingest([msg(NOTIF, 's', s3), msg(NOTIF, 'r', '{"report":"x"}')], GRAPH)).toEqual(
      [],
    );
    const single: Graph = { nodes: GRAPH.nodes, edges: [edge(SCHEDULE, NOTIF)] };
    const [fromSchedule] = new Tracer().ingest([msg(NOTIF, 'r', '{"report":"x"}')], single);
    expect(path(fromSchedule!.hops)).toEqual([[SCHEDULE, NOTIF, 'ok', 'inferred']]);
  });

  it('el destino OnFailure de una Lambda es un salto a DLQ visto', () => {
    const body = JSON.stringify({
      requestContext: { requestId: 'r1', functionArn: `${FN}:$LATEST`, condition: 'Error' },
      requestPayload: { correlationId: 'corr-5' },
    });
    const [execution] = new Tracer().ingest([msg(DLQ, 'x', body)], GRAPH);
    expect(path(execution!.hops)).toEqual([[FN, DLQ, 'dlq', 'observed']]);
    expect(execution!.hops[0]!.transport).toBe('Lambda → DLQ');
  });

  it('recuerda como mucho `limit` ejecuciones y olvida las que llevan más tiempo quietas', () => {
    const tracer = new Tracer({ limit: 2 });
    const order = (n: number) => msg(NOTIF, `m${n}`, snsBody(`{"correlationId":"c${n}"}`));
    tracer.ingest([order(1)], GRAPH);
    tracer.ingest([order(2)], GRAPH);
    tracer.ingest([order(3)], GRAPH);
    expect(tracer.list().map((e) => e.id)).toEqual(['c2', 'c3']);
    tracer.clear();
    expect(tracer.list()).toEqual([]);
  });

  it('normaliza la hora de cada sobre, y si no la entiende usa la de llegada', () => {
    const event = { ...eventBody({ correlationId: 'corr-1' }), time: 'ayer' };
    // SNS con desfase `+00:00` en vez de `Z`: `Hop.at` solo acepta lo segundo.
    const body = snsBody(JSON.stringify(event), { Timestamp: '2026-12-07T10:00:00+00:00' });
    const [execution] = new Tracer().ingest(
      [msg(DLQ, 'd', body, { deadLetterSource: ORDERS })],
      GRAPH,
    );
    expect(execution!.hops.map((h) => h.at)).toEqual([
      // Bus → tópico: llega al tópico a la hora del sobre de SNS, ya normalizada.
      '2026-12-07T10:00:00.000Z',
      SENT,
      '2026-12-07T10:00:00.051Z',
      '2026-12-07T10:00:00.052Z',
    ]);
    const fallback: Graph = { nodes: GRAPH.nodes, edges: [edge(BUS, TOPIC), edge(TOPIC, NOTIF)] };
    const withEvent = snsBody(JSON.stringify({ ...eventBody({}), time: 'ayer' }), {
      Timestamp: 'ayer',
    });
    const [x] = new Tracer().ingest([msg(NOTIF, 'x', withEvent)], fallback);
    expect(x!.hops.map((h) => h.at)).toEqual([SENT, SENT]);
  });

  it('recorta los mensajes grandes', () => {
    const tracer = new Tracer({ maxMessageChars: 10 });
    const [execution] = tracer.ingest(
      [msg(NOTIF, 'g', snsBody(JSON.stringify({ correlationId: 'g', text: 'x'.repeat(50) })))],
      GRAPH,
    );
    const message = execution!.hops[0]!.message as string;
    expect(message).toHaveLength(11);
    expect(message.endsWith('…')).toBe(true);
  });
});

describe('Tracer: invocaciones de Lambda', () => {
  // Los logs nombran la función por su nombre, no por su ARN: el grafo de prueba la etiqueta.
  const NAMED: Graph = {
    nodes: GRAPH.nodes.map((n) => (n.id === FN ? { ...n, label: 'procesar' } : n)),
    edges: GRAPH.edges,
  };
  const invocation = (extra: Partial<LambdaInvocation> = {}): LambdaInvocation => ({
    functionName: 'procesar',
    requestId: 'req-1',
    startedAt: '2026-12-07T10:00:01.000Z',
    failed: false,
    ...extra,
  });

  it('sin ejecución previa crea la ejecución con un salto deducido desde su único origen', () => {
    const [execution] = new Tracer().ingestInvocations(
      [invocation({ correlationId: 'corr-1', durationMs: 2.6, event: 'OrderCreated' })],
      NAMED,
    );
    expect(execution).toMatchObject({ id: 'corr-1', correlationId: 'corr-1' });
    expect(path(execution!.hops)).toEqual([[ORDERS, FN, 'ok', 'inferred']]);
    expect(execution!.hops[0]).toMatchObject({
      transport: 'SQS → Lambda (3 ms)',
      at: '2026-12-07T10:00:01.000Z',
      event: 'OrderCreated',
      message: { requestId: 'req-1', durationMs: 2.6 },
    });
  });

  it('un reintento que falla igual no vuelve a enviar la ejecución', () => {
    const tracer = new Tracer();
    const failed = (requestId: string) =>
      invocation({ requestId, correlationId: 'corr-1', failed: true, error: 'boom' });
    expect(tracer.ingestInvocations([failed('r1')], NAMED)).toHaveLength(1);
    expect(tracer.ingestInvocations([failed('r2'), failed('r3')], NAMED)).toEqual([]);
  });

  it('si el log del fallo llega antes que la DLQ, el salto a la Lambda acaba visto y la DLQ va al final', () => {
    const tracer = new Tracer();
    tracer.ingestInvocations(
      [
        invocation({
          correlationId: 'corr-1',
          failed: true,
          startedAt: '2026-12-07T10:00:05.000Z',
        }),
      ],
      NAMED,
    );
    const [execution] = tracer.ingest(
      [msg(DLQ, 'd1', snsBody(ORDER), { deadLetterSource: ORDERS, receiveCount: 3 })],
      NAMED,
    );
    expect(path(execution!.hops)).toEqual([
      [TOPIC, ORDERS, 'ok', 'observed'],
      [ORDERS, FN, 'error', 'observed'],
      [ORDERS, DLQ, 'dlq', 'observed'],
    ]);
    // El envío original es de las 10:00:00; la DLQ llega después del último intento.
    expect(execution!.hops[2]!.at).toBe('2026-12-07T10:00:05.001Z');
  });

  it('sin duración el transporte no la menciona', () => {
    const [execution] = new Tracer().ingestInvocations([invocation()], NAMED);
    expect(execution!.hops[0]!.transport).toBe('SQS → Lambda');
  });

  it('si la ejecución ya pasó por el origen, el salto es visto', () => {
    const tracer = new Tracer();
    tracer.ingest([msg(ORDERS, 'm1', snsBody(ORDER))], NAMED);
    const [execution] = tracer.ingestInvocations([invocation({ correlationId: 'corr-1' })], NAMED);
    expect(path(execution!.hops)).toEqual([
      [TOPIC, ORDERS, 'ok', 'observed'],
      [ORDERS, FN, 'ok', 'observed'],
    ]);
  });

  it('una invocación fallida es un salto de error con su mensaje', () => {
    const [execution] = new Tracer().ingestInvocations(
      [invocation({ correlationId: 'corr-1', failed: true, error: 'boom' })],
      NAMED,
    );
    expect(path(execution!.hops)).toEqual([[ORDERS, FN, 'error', 'inferred']]);
    expect(execution!.hops[0]!.message).toMatchObject({ error: 'boom' });
  });

  it('el fallo visto en los logs gana a la deducción de la DLQ y no se duplica', () => {
    const body = snsBody(JSON.stringify(eventBody({ orderId: '1', correlationId: 'corr-1' })));
    const dlq = msg(DLQ, 'd1', body, { deadLetterSource: ORDERS, receiveCount: 3 });
    const failed = invocation({ correlationId: 'corr-1', failed: true, error: 'boom' });
    const errors = (hops: readonly Hop[]) =>
      path(hops.filter((h) => h.from === ORDERS && h.to === FN && h.status === 'error'));

    const a = new Tracer();
    a.ingest([dlq], NAMED);
    const [afterLogs] = a.ingestInvocations([failed], NAMED);
    expect(errors(afterLogs!.hops)).toEqual([[ORDERS, FN, 'error', 'observed']]);

    const b = new Tracer();
    b.ingestInvocations([failed], NAMED);
    const [afterDlq] = b.ingest([dlq], NAMED);
    // Con los logs primero el origen aún no estaba visto: queda uno solo, aunque deducido.
    expect(errors(afterDlq!.hops)).toHaveLength(1);
  });

  it('sin correlación la ejecución es lambda:<requestId>', () => {
    const [execution] = new Tracer().ingestInvocations([invocation()], NAMED);
    expect(execution!.id).toBe('lambda:req-1');
    expect(execution).not.toHaveProperty('correlationId');
  });

  it('una función que no está en el grafo no produce ejecución', () => {
    const tracer = new Tracer();
    expect(tracer.ingestInvocations([invocation({ functionName: 'otra' })], NAMED)).toEqual([]);
    expect(tracer.list()).toEqual([]);
  });

  it('con varios orígenes posibles y sin ejecución previa que los distinga no la produce', () => {
    const other = arn('sqs', 'otra-cola');
    const two: Graph = {
      nodes: [...NAMED.nodes, node(other, 'queue')],
      edges: [...NAMED.edges, edge(other, FN)],
    };
    const tracer = new Tracer();
    expect(tracer.ingestInvocations([invocation({ correlationId: 'corr-1' })], two)).toEqual([]);
    expect(tracer.list()).toEqual([]);
    // Si la ejecución ya pasó por uno de los dos, ese es el origen.
    tracer.ingest([msg(ORDERS, 'm1', snsBody(ORDER))], two);
    const [execution] = tracer.ingestInvocations([invocation({ correlationId: 'corr-1' })], two);
    expect(path(execution!.hops).at(-1)).toEqual([ORDERS, FN, 'ok', 'observed']);
  });
});

describe('Tracer.ingestSpied', () => {
  const spied = (
    kind: SpiedMessage['kind'],
    source: string,
    body: string,
    targets: string[],
    extra: Partial<SpiedMessage> = {},
  ): SpiedMessage => ({ kind, source, messageId: 'spy-1', body, sentAt: SENT, targets, ...extra });

  it('un mensaje de un tópico reparte saltos inferidos a cada destino, sin salto tópico → tópico', () => {
    const tracer = new Tracer();
    const [execution] = tracer.ingestSpied(
      [spied('sns', TOPIC, snsBody(ORDER), [NOTIF, FN])],
      GRAPH,
    );
    expect(execution).toMatchObject({ id: 'corr-1', correlationId: 'corr-1' });
    const delivered = execution!.hops.filter((h) => h.from === TOPIC);
    expect(delivered.map((h) => [h.to, h.status, h.evidence])).toEqual([
      [NOTIF, 'ok', 'inferred'],
      [FN, 'ok', 'inferred'],
    ]);
    expect(delivered[0]).toMatchObject({ transport: 'SNS → SQS' });
    expect(delivered[1]).toMatchObject({ transport: 'SNS → Lambda' });
    expect(execution!.hops.some((h) => h.from === h.to)).toBe(false);
  });

  it('un evento en el espía de un bus da el salto bus → destino, con id events:<id del evento>', () => {
    const tracer = new Tracer();
    const body = JSON.stringify(eventBody({ orderId: '1' }));
    const [execution] = tracer.ingestSpied([spied('events', BUS, body, [TOPIC])], GRAPH);
    expect(execution!.id).toBe('events:ev-1');
    expect(path(execution!.hops)).toEqual([[BUS, TOPIC, 'ok', 'inferred']]);
    expect(execution!.hops[0]).toMatchObject({ transport: 'EventBridge → SNS' });
  });

  it('un tópico con un evento de EventBridge dentro muestra bus → tópico antes del reparto', () => {
    const tracer = new Tracer();
    const body = snsBody(JSON.stringify(eventBody({ orderId: '1', correlationId: 'corr-1' })));
    const [execution] = tracer.ingestSpied([spied('sns', TOPIC, body, [ORDERS])], GRAPH);
    expect(path(execution!.hops)).toEqual([
      [BUS, TOPIC, 'ok', 'inferred'],
      [TOPIC, ORDERS, 'ok', 'inferred'],
    ]);
    expect(Date.parse(execution!.hops[0]!.at)).toBeLessThan(Date.parse(execution!.hops[1]!.at));
  });

  it('después, el mismo mensaje visto en la cola vuelve observado el salto tópico → cola', () => {
    const tracer = new Tracer();
    const body = snsBody(ORDER);
    const [first] = tracer.ingestSpied([spied('sns', TOPIC, body, [NOTIF])], GRAPH);
    expect(path(first!.hops.filter((h) => h.to === NOTIF))).toEqual([
      [TOPIC, NOTIF, 'ok', 'inferred'],
    ]);
    const [after] = tracer.ingest([msg(NOTIF, 'm1', body)], GRAPH);
    expect(after!.id).toBe(first!.id);
    expect(tracer.list()).toHaveLength(1);
    expect(path(after!.hops.filter((h) => h.to === NOTIF))).toEqual([
      [TOPIC, NOTIF, 'ok', 'observed'],
    ]);
  });

  it('una fuente que no está en el grafo se ignora', () => {
    const tracer = new Tracer();
    const other = arn('sns', 'desconocido');
    expect(tracer.ingestSpied([spied('sns', other, snsBody(ORDER), [NOTIF])], GRAPH)).toEqual([]);
    expect(tracer.list()).toEqual([]);
  });

  it('un destino que no está en el grafo no produce salto', () => {
    const tracer = new Tracer();
    const [execution] = tracer.ingestSpied(
      [spied('sns', TOPIC, snsBody(ORDER), [arn('sqs', 'fuera'), NOTIF])],
      GRAPH,
    );
    expect(execution!.hops.filter((h) => h.from === TOPIC).map((h) => h.to)).toEqual([NOTIF]);
  });

  it('el mismo mensaje espiado dos veces no cambia la ejecución', () => {
    const tracer = new Tracer();
    const message = spied('sns', TOPIC, snsBody(ORDER), [NOTIF]);
    expect(tracer.ingestSpied([message], GRAPH)).toHaveLength(1);
    expect(tracer.ingestSpied([message], GRAPH)).toEqual([]);
  });

  it('un cuerpo que no es de ningún servicio, sin destinos ni origen deducible, no produce nada', () => {
    const tracer = new Tracer();
    const lonely: Graph = { nodes: [node(TOPIC, 'topic')], edges: [] };
    expect(tracer.ingestSpied([spied('sns', TOPIC, 'texto suelto', [])], lonely)).toEqual([]);
  });

  it('sin correlación ni sobre, la ejecución es spy:<origen>#<id del mensaje>', () => {
    const tracer = new Tracer();
    const [execution] = tracer.ingestSpied([spied('sns', TOPIC, 'texto suelto', [NOTIF])], GRAPH);
    expect(execution!.id).toBe(`spy:${TOPIC}#spy-1`);
  });
});
