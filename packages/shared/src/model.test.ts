import { describe, expect, it } from 'vitest';
import { GraphNode, Hop, Topology } from './model.js';

describe('Hop', () => {
  const valid = {
    from: 'svc-reservas',
    to: 'arn:aws:sns:us-east-1:000000000000:reservas-events',
    transport: 'SNS Publish',
    status: 'ok',
    at: '2026-12-05T10:00:00.000Z',
  };

  it('acepta un salto válido', () => {
    expect(Hop.parse(valid)).toEqual(valid);
  });

  it('acepta el mensaje y el cambio de estado del recurso', () => {
    const hop = { ...valid, message: { type: 'VehicleReserved' }, stateChange: 'A → B' };
    expect(Hop.parse(hop)).toEqual(hop);
  });

  it('rechaza un estado desconocido', () => {
    expect(Hop.safeParse({ ...valid, status: 'lost' }).success).toBe(false);
  });

  it('rechaza una fecha que no es ISO 8601', () => {
    expect(Hop.safeParse({ ...valid, at: 'ayer' }).success).toBe(false);
  });
});

describe('Topology', () => {
  const topology = {
    graph: {
      nodes: [{ id: 'arn:aws:firehose:us-east-1:1:deliverystream/d', kind: 'other', label: 'd' }],
      edges: [],
    },
    issues: [{ service: 'Lambda', message: 'Servicio no disponible' }],
    discoveredAt: '2026-12-06T10:00:00.000Z',
  };

  it('acepta un grafo con recursos desconocidos e incidencias', () => {
    expect(Topology.parse(topology)).toEqual(topology);
  });

  it('acepta la marca de DLQ en un nodo', () => {
    const node = { id: 'q', kind: 'queue', label: 'q', dlq: true };
    expect(GraphNode.parse(node)).toEqual(node);
  });

  it('rechaza una fecha de descubrimiento que no es ISO 8601', () => {
    expect(Topology.safeParse({ ...topology, discoveredAt: 'ahora' }).success).toBe(false);
  });
});
