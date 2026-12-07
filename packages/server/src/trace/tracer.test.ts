// El correlador con la arquitectura de ejemplo (EventBridge → SNS → SQS con DLQ → Lambda, más
// S3 y Scheduler hacia la cola de avisos), en otra cuenta y región para no dar nada por hecho.
import type { Graph, Hop } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { eventBody, snsBody } from './testBodies.js';
import type { PeekedMessage } from './peek.js';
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
