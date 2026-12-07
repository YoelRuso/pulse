import { describe, expect, it } from 'vitest';
import { discover, LocalStackUnreachableError, mergeFragments } from './discover.js';
import { discoveredEdge, type Discoverer, type Fragment } from './fragment.js';

const TOPIC = 'arn:aws:sns:us-east-1:000000000000:pedidos';
const QUEUE = 'arn:aws:sqs:us-east-1:000000000000:cola';
const STREAM = 'arn:aws:kinesis:us-east-1:000000000000:stream/clics';

const ok = (service: string, fragment: Fragment): Discoverer => ({
  service,
  run: async () => fragment,
});
const failing = (service: string, error: unknown): Discoverer => ({
  service,
  run: async () => {
    throw error;
  },
});

/** Error del SDK con respuesta: el servicio contestó, pero con un fallo. */
const serviceError = (msg: string) =>
  Object.assign(new Error(msg), { $metadata: { httpStatusCode: 500 } });
/** Error de red: no hubo respuesta. */
const networkError = () =>
  Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:4566'), { $metadata: {} });

const NOW = () => new Date('2026-12-06T10:00:00.000Z');

describe('mergeFragments', () => {
  it('une nodos y conexiones sin duplicar', () => {
    const topic = { id: TOPIC, kind: 'topic' as const, label: 'pedidos' };
    const queue = { id: QUEUE, kind: 'queue' as const, label: 'cola' };
    const merged = mergeFragments([
      { nodes: [topic], edges: [discoveredEdge(TOPIC, QUEUE)] },
      { nodes: [queue], edges: [discoveredEdge(TOPIC, QUEUE)] },
    ]);
    expect(merged.nodes).toEqual([topic, queue]);
    expect(merged.edges).toHaveLength(1);
  });

  it('crea un nodo para un destino que nadie ha descubierto, con su tipo si lo conoce', () => {
    const merged = mergeFragments([{ nodes: [], edges: [discoveredEdge(STREAM, QUEUE)] }]);
    expect(merged.nodes).toEqual([
      { id: STREAM, kind: 'stream', label: 'clics', resource: STREAM },
      { id: QUEUE, kind: 'queue', label: 'cola', resource: QUEUE },
    ]);
  });

  it('no pierde la marca de DLQ al unir el mismo recurso', () => {
    const merged = mergeFragments([
      { nodes: [{ id: QUEUE, kind: 'queue', label: 'cola', dlq: true }], edges: [] },
      { nodes: [{ id: QUEUE, kind: 'queue', label: 'cola' }], edges: [] },
    ]);
    expect(merged.nodes[0]?.dlq).toBe(true);
  });
});

describe('discover', () => {
  it('devuelve el grafo unido, sin incidencias y con la hora', async () => {
    const topology = await discover(
      [ok('SNS', { nodes: [{ id: TOPIC, kind: 'topic', label: 'pedidos' }], edges: [] })],
      NOW,
    );
    expect(topology).toEqual({
      // Sin etiquetas, el dominio sale del nombre (ADR 0011).
      graph: {
        nodes: [
          { id: TOPIC, kind: 'topic', label: 'pedidos', group: 'pedidos', groupSource: 'name' },
        ],
        edges: [],
      },
      issues: [],
      discoveredAt: '2026-12-06T10:00:00.000Z',
    });
  });

  it('si falla un servicio, devuelve el resto y anota el fallo', async () => {
    const topology = await discover(
      [
        ok('SNS', { nodes: [{ id: TOPIC, kind: 'topic', label: 'pedidos' }], edges: [] }),
        failing('Lambda', serviceError('Servicio no disponible')),
      ],
      NOW,
    );
    expect(topology.graph.nodes).toHaveLength(1);
    expect(topology.issues).toEqual([{ service: 'Lambda', message: 'Servicio no disponible' }]);
  });

  it('si todos fallan por la red, LocalStack no está: lanza un error propio', async () => {
    await expect(
      discover([failing('SNS', networkError()), failing('SQS', networkError())], NOW),
    ).rejects.toBeInstanceOf(LocalStackUnreachableError);
  });

  it('un fallo de Pulse en todos los servicios no se confunde con LocalStack caído', async () => {
    const topology = await discover(
      [failing('SNS', new TypeError('x')), failing('SQS', new TypeError('y'))],
      NOW,
    );
    expect(topology.issues).toHaveLength(2);
  });

  it('si todos fallan pero LocalStack responde, devuelve las incidencias', async () => {
    const topology = await discover(
      [failing('SNS', serviceError('a')), failing('SQS', networkError())],
      NOW,
    );
    expect(topology.graph).toEqual({ nodes: [], edges: [] });
    expect(topology.issues.map((i) => i.service)).toEqual(['SNS', 'SQS']);
  });
});
