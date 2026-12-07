// Traductores de cada servicio, con respuestas como las de LocalStack pero sin llamarlo.
// Cuenta y región distintas de las de LocalStack por defecto: nada debe darlas por hechas.
import { describe, expect, it } from 'vitest';
import { spyName } from '../spies/naming.js';
import { translateEventBridge } from './eventbridge.js';
import { translateLambda } from './lambda.js';
import { bucketArn, translateS3 } from './s3.js';
import { translateScheduler } from './scheduler.js';
import { translateSns } from './sns.js';
import { translateSqs } from './sqs.js';

const arn = (service: string, resource: string) =>
  `arn:aws:${service}:eu-south-2:123456789012:${resource}`;

const TOPIC = arn('sns', 'pedidos');
const QUEUE = arn('sqs', 'pedidos-cola');
const DLQ = arn('sqs', 'pedidos-dlq');
const FN = arn('lambda', 'function:procesar');

describe('translateSns', () => {
  it('crea un nodo por tópico y una conexión por suscripción a un ARN', () => {
    const f = translateSns({
      topicArns: [TOPIC, arn('sns', 'avisos.fifo')],
      subscriptions: [
        { TopicArn: TOPIC, Protocol: 'sqs', Endpoint: QUEUE },
        { TopicArn: TOPIC, Protocol: 'lambda', Endpoint: `${FN}:prod` },
      ],
    });
    expect(f.nodes.map((n) => [n.label, n.kind, n.subtitle])).toEqual([
      ['pedidos', 'topic', 'Tópico estándar'],
      ['avisos.fifo', 'topic', 'Tópico FIFO'],
    ]);
    expect(f.edges.map((e) => [e.source, e.target, e.origin])).toEqual([
      [TOPIC, QUEUE, 'discovered'],
      // La Lambda se enlaza sin el alias, al mismo nodo que la función.
      [TOPIC, FN, 'discovered'],
    ]);
  });

  it('pinta un endpoint HTTP como aplicación', () => {
    const url = 'http://host.docker.internal:8081/avisos';
    const f = translateSns({
      topicArns: [TOPIC],
      subscriptions: [{ TopicArn: TOPIC, Protocol: 'http', Endpoint: url }],
    });
    expect(f.nodes[1]).toMatchObject({ id: url, kind: 'app', label: 'host.docker.internal:8081' });
    expect(f.edges).toEqual([expect.objectContaining({ source: TOPIC, target: url })]);
  });

  it('omite las suscripciones a colas espía de Pulse', () => {
    const spy = arn('sqs', spyName('sns', TOPIC));
    const f = translateSns({
      topicArns: [TOPIC],
      subscriptions: [
        { TopicArn: TOPIC, Protocol: 'sqs', Endpoint: spy },
        { TopicArn: TOPIC, Protocol: 'sqs', Endpoint: QUEUE },
      ],
    });
    expect(f.edges.map((e) => e.target)).toEqual([QUEUE]);
  });

  it('ignora email, sms y suscripciones incompletas', () => {
    const f = translateSns({
      topicArns: [TOPIC],
      subscriptions: [
        { TopicArn: TOPIC, Protocol: 'email', Endpoint: 'alguien@ejemplo.com' },
        { TopicArn: TOPIC, Protocol: 'sqs' },
        { TopicArn: TOPIC, Protocol: 'https', Endpoint: 'no es una url' },
      ],
    });
    expect(f.edges).toEqual([]);
    expect(f.nodes).toHaveLength(1);
  });
});

describe('translateSqs', () => {
  const queueUrl = (name: string) => `http://localhost:4566/123456789012/${name}`;

  it('enlaza cada cola con su DLQ y marca la DLQ', () => {
    const f = translateSqs([
      {
        url: queueUrl('pedidos-cola'),
        attributes: {
          QueueArn: QUEUE,
          RedrivePolicy: JSON.stringify({ deadLetterTargetArn: DLQ, maxReceiveCount: '3' }),
        },
      },
      { url: queueUrl('pedidos-dlq'), attributes: { QueueArn: DLQ } },
    ]);
    expect(f.nodes).toEqual([
      {
        id: QUEUE,
        kind: 'queue',
        label: 'pedidos-cola',
        subtitle: 'Cola estándar',
        resource: queueUrl('pedidos-cola'),
      },
      {
        id: DLQ,
        kind: 'queue',
        label: 'pedidos-dlq',
        subtitle: 'Cola estándar',
        resource: queueUrl('pedidos-dlq'),
        dlq: true,
      },
    ]);
    expect(f.edges).toEqual([expect.objectContaining({ source: QUEUE, target: DLQ })]);
  });

  it('distingue las colas FIFO', () => {
    const f = translateSqs([
      {
        url: queueUrl('a.fifo'),
        attributes: { QueueArn: arn('sqs', 'a.fifo'), FifoQueue: 'true' },
      },
    ]);
    expect(f.nodes[0]?.subtitle).toBe('Cola FIFO');
  });

  it('ignora una RedrivePolicy que no se entiende', () => {
    const f = translateSqs([
      { url: queueUrl('a'), attributes: { QueueArn: QUEUE, RedrivePolicy: '{roto' } },
      { url: queueUrl('b'), attributes: { QueueArn: DLQ, RedrivePolicy: '{"otra":1}' } },
    ]);
    expect(f.edges).toEqual([]);
  });

  it('omite las colas espía de Pulse, con ARN o solo con URL', () => {
    const spy = spyName('sns', TOPIC);
    const f = translateSqs([
      { url: queueUrl(spy), attributes: { QueueArn: arn('sqs', spy) } },
      { url: queueUrl(spyName('events', TOPIC)), attributes: {} },
      { url: queueUrl('pedidos-cola'), attributes: { QueueArn: QUEUE } },
    ]);
    expect(f.nodes.map((n) => n.id)).toEqual([QUEUE]);
  });

  it('sin ARN, usa la URL como id y su final como nombre', () => {
    const f = translateSqs([{ url: queueUrl('suelta'), attributes: {} }]);
    expect(f.nodes[0]).toMatchObject({ id: queueUrl('suelta'), label: 'suelta' });
  });
});

describe('translateLambda', () => {
  it('crea un nodo por función y enlaza sus fuentes activas', () => {
    const f = translateLambda({
      functions: [
        { FunctionName: 'procesar', FunctionArn: FN, Runtime: 'python3.12' },
        {
          FunctionName: 'imagen',
          FunctionArn: arn('lambda', 'function:imagen'),
          PackageType: 'Image',
        },
      ],
      mappings: [
        { EventSourceArn: QUEUE, FunctionArn: `${FN}:3`, State: 'Enabled' },
        { EventSourceArn: DLQ, FunctionArn: FN, State: 'Disabled' },
      ],
      invokeConfigs: [],
    });
    expect(f.nodes.map((n) => [n.id, n.label, n.subtitle])).toEqual([
      [FN, 'procesar', 'python3.12'],
      [arn('lambda', 'function:imagen'), 'imagen', 'Image'],
    ]);
    expect(f.edges).toEqual([expect.objectContaining({ source: QUEUE, target: FN })]);
  });

  it('enlaza la función con sus destinos de éxito y de fallo', () => {
    const f = translateLambda({
      functions: [{ FunctionName: 'procesar', FunctionArn: FN }],
      mappings: [],
      invokeConfigs: [
        {
          FunctionArn: `${FN}:$LATEST`,
          DestinationConfig: {
            OnSuccess: { Destination: TOPIC },
            OnFailure: { Destination: DLQ },
          },
        },
        { FunctionArn: FN, DestinationConfig: {} },
      ],
    });
    expect(f.edges.map((e) => [e.source, e.target])).toEqual([
      [FN, TOPIC],
      [FN, DLQ],
    ]);
  });
});

describe('translateS3', () => {
  it('crea un nodo por bucket y enlaza sus notificaciones', () => {
    const f = translateS3([
      {
        name: 'recibos',
        notifications: {
          QueueConfigurations: [{ QueueArn: QUEUE, Events: ['s3:ObjectCreated:*'] }],
          TopicConfigurations: [{ TopicArn: TOPIC, Events: ['s3:ObjectRemoved:*'] }],
          LambdaFunctionConfigurations: [
            { LambdaFunctionArn: `${FN}:prod`, Events: ['s3:ObjectCreated:*'] },
          ],
          EventBridgeConfiguration: {},
        },
      },
      { name: 'vacio', notifications: {} },
    ]);
    expect(f.nodes.map((n) => [n.id, n.kind, n.label])).toEqual([
      ['arn:aws:s3:::recibos', 'bucket', 'recibos'],
      ['arn:aws:s3:::vacio', 'bucket', 'vacio'],
    ]);
    expect(f.edges.map((e) => [e.source, e.target])).toEqual([
      [bucketArn('recibos'), QUEUE],
      [bucketArn('recibos'), TOPIC],
      [bucketArn('recibos'), FN],
    ]);
  });
});

describe('translateEventBridge', () => {
  const DEFAULT_BUS = arn('events', 'event-bus/default');
  const BUS = arn('events', 'event-bus/pedidos');

  it('enlaza el bus con los destinos de sus reglas y omite el bus por defecto sin reglas', () => {
    const f = translateEventBridge({
      buses: [
        { Name: 'default', Arn: DEFAULT_BUS },
        { Name: 'pedidos', Arn: BUS },
      ],
      rules: [
        {
          rule: {
            Name: 'nuevos',
            Arn: arn('events', 'rule/pedidos/nuevos'),
            EventBusName: 'pedidos',
            EventPattern: '{"source":["tienda"]}',
            State: 'ENABLED',
          },
          targets: [
            { Id: '1', Arn: QUEUE },
            { Id: '2', Arn: `${FN}:prod` },
          ],
        },
        {
          rule: {
            Name: 'apagada',
            Arn: arn('events', 'rule/pedidos/apagada'),
            EventBusName: 'pedidos',
            State: 'DISABLED',
          },
          targets: [{ Id: '1', Arn: TOPIC }],
        },
      ],
    });
    expect(f.nodes.map((n) => [n.id, n.kind, n.label])).toEqual([[BUS, 'eventbus', 'pedidos']]);
    expect(f.edges.map((e) => [e.source, e.target])).toEqual([
      [BUS, QUEUE],
      [BUS, FN],
    ]);
  });

  it('omite las reglas espía de Pulse y sus destinos', () => {
    const spy = spyName('events', BUS);
    const f = translateEventBridge({
      buses: [{ Name: 'pedidos', Arn: BUS }],
      rules: [
        {
          rule: {
            Name: spy,
            Arn: arn('events', `rule/pedidos/${spy}`),
            EventBusName: 'pedidos',
            EventPattern: '{"source":[{"prefix":""}]}',
            State: 'ENABLED',
          },
          targets: [{ Id: '1', Arn: arn('sqs', spy) }],
        },
        {
          rule: {
            Name: 'nuevos',
            Arn: arn('events', 'rule/pedidos/nuevos'),
            EventBusName: 'pedidos',
            EventPattern: '{"source":["tienda"]}',
          },
          targets: [{ Id: '1', Arn: QUEUE }],
        },
      ],
    });
    expect(f.edges.map((e) => [e.source, e.target])).toEqual([[BUS, QUEUE]]);
  });

  it('pinta una regla programada como programación y el bus por defecto si se usa', () => {
    const RULE = arn('events', 'rule/cada-hora');
    const f = translateEventBridge({
      buses: [{ Name: 'default', Arn: DEFAULT_BUS }],
      rules: [
        {
          rule: { Name: 'cada-hora', Arn: RULE, ScheduleExpression: 'rate(1 hour)' },
          targets: [{ Id: '1', Arn: FN }],
        },
        {
          rule: { Name: 'avisos', Arn: arn('events', 'rule/avisos'), EventPattern: '{}' },
          targets: [{ Id: '1', Arn: TOPIC }],
        },
      ],
    });
    expect(f.nodes.map((n) => [n.id, n.kind, n.subtitle])).toEqual([
      [RULE, 'schedule', 'rate(1 hour)'],
      [DEFAULT_BUS, 'eventbus', 'Bus de eventos'],
    ]);
    expect(f.edges.map((e) => [e.source, e.target])).toEqual([
      [RULE, FN],
      [DEFAULT_BUS, TOPIC],
    ]);
  });
});

describe('translateScheduler', () => {
  const schedule = (name: string) => arn('scheduler', `schedule/default/${name}`);

  it('crea un nodo por programación y la enlaza con su destino', () => {
    const f = translateScheduler([
      { Name: 'informe', Arn: schedule('informe'), GroupName: 'default', Target: { Arn: QUEUE } },
      {
        Name: 'apagada',
        Arn: schedule('apagada'),
        GroupName: 'nocturnas',
        State: 'DISABLED',
        Target: { Arn: FN },
      },
      {
        Name: 'universal',
        Arn: schedule('universal'),
        Target: { Arn: 'arn:aws:scheduler:::aws-sdk:sqs:sendMessage' },
      },
    ]);
    expect(f.nodes.map((n) => [n.label, n.kind, n.subtitle])).toEqual([
      ['informe', 'schedule', 'Programación'],
      ['apagada', 'schedule', 'Grupo nocturnas'],
      ['universal', 'schedule', 'Programación'],
    ]);
    expect(f.edges.map((e) => [e.source, e.target])).toEqual([[schedule('informe'), QUEUE]]);
  });
});
