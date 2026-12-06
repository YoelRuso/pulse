// Traductores de cada servicio, con respuestas como las de LocalStack pero sin llamarlo.
// Cuenta y región distintas de las de LocalStack por defecto: nada debe darlas por hechas.
import { describe, expect, it } from 'vitest';
import { translateLambda } from './lambda.js';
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
    });
    expect(f.nodes.map((n) => [n.id, n.label, n.subtitle])).toEqual([
      [FN, 'procesar', 'python3.12'],
      [arn('lambda', 'function:imagen'), 'imagen', 'Image'],
    ]);
    expect(f.edges).toEqual([expect.objectContaining({ source: QUEUE, target: FN })]);
  });
});
