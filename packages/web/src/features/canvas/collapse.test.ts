import type { Graph, GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { boxSummary, foldedBoxes, foldGraph, outerBoxes } from './collapse.js';

const node = (id: string, kind: GraphNode['kind'], extra: Partial<GraphNode> = {}): GraphNode => ({
  id,
  label: id,
  kind,
  ...extra,
});
const edge = (source: string, target: string, origin?: 'configured') => ({
  id: `${source}>${target}`,
  source,
  target,
  ...(origin ? { origin } : {}),
});

// Pedidos publica en su tópico; Envíos lee dos colas suscritas a él y tiene una DLQ.
const graph = {
  nodes: [
    node('pedidos', 'container'),
    node('pedidos-events', 'topic'),
    node('envios', 'container'),
    node('envios-a', 'queue'),
    node('envios-b', 'queue'),
    node('envios-dlq', 'queue', { dlq: true }),
  ],
  edges: [
    edge('pedidos', 'pedidos-events', 'configured'),
    edge('pedidos-events', 'envios-a'),
    edge('pedidos-events', 'envios-b'),
    edge('envios-a', 'envios'),
    edge('envios-a', 'envios-dlq'),
  ],
} as Graph;
const members = new Map<string, string[]>([
  ['pedidos', ['svc:pedidos', 'svc:pedidos#service']],
  ['pedidos-events', ['svc:pedidos', 'svc:pedidos#publishes']],
  ['envios', ['svc:envios', 'svc:envios#service']],
  ['envios-a', ['svc:envios', 'svc:envios#queues']],
  ['envios-b', ['svc:envios', 'svc:envios#queues']],
  ['envios-dlq', ['svc:envios', 'svc:envios#dlq']],
]);

describe('foldGraph', () => {
  it('sin cajas plegadas, las conexiones son las de siempre', () => {
    const view = foldGraph(graph, members, new Set());
    expect(view.hidden.size).toBe(0);
    expect(view.edges.map((e) => e.id)).toEqual(graph.edges.map((e) => e.id));
    expect(view.edges.every((e) => e.count === 1)).toBe(true);
  });

  it('una caja plegada oculta sus recursos y junta lo que entra en ella', () => {
    const view = foldGraph(graph, members, new Set(['svc:envios']));
    expect([...view.hidden.keys()].sort()).toEqual([
      'envios',
      'envios-a',
      'envios-b',
      'envios-dlq',
    ]);
    // Las dos suscripciones llegan a la tarjeta como una sola, con las dos dentro.
    const into = view.edges.find((e) => e.target === 'svc:envios')!;
    expect(into).toMatchObject({ source: 'pedidos-events', count: 2 });
    expect(into.keys).toEqual(['pedidos-events>envios-a', 'pedidos-events>envios-b']);
    expect(into.id).not.toBe('pedidos-events>envios-a');
    // Lo de dentro (cola → servicio, cola → DLQ) no se ve.
    expect(view.edges).toHaveLength(2);
  });

  it('entre dos cajas plegadas queda una conexión, y es discontinua solo si todas lo son', () => {
    const view = foldGraph(graph, members, new Set(['svc:envios', 'svc:pedidos']));
    expect(view.edges).toEqual([
      expect.objectContaining({ source: 'svc:pedidos', target: 'svc:envios', count: 2 }),
    ]);
    expect(view.edges[0]!.configured).toBe(false);
    const own = foldGraph(graph, members, new Set(['svc:pedidos']));
    expect(own.edges.find((e) => e.target === 'envios-a')?.configured).toBe(false);
  });
});

describe('foldedBoxes', () => {
  it('«Por servicio» empieza con todo plegado; «Por dominio», con nada', () => {
    const one = new Map([...members, ['suelta', ['grp:x', 'grp:x#other']]]);
    expect([...foldedBoxes(undefined, one, 'service')].sort()).toEqual([
      'grp:x',
      'svc:envios',
      'svc:pedidos',
    ]);
    expect(foldedBoxes(undefined, one, 'domain').size).toBe(0);
  });

  it('lo guardado manda, y se olvida lo que ya no existe', () => {
    expect([...foldedBoxes(['svc:envios', 'svc:viejo'], members, 'service')]).toEqual([
      'svc:envios',
    ]);
    expect(foldedBoxes([], members, 'service').size).toBe(0);
  });

  it('outerBoxes lista cada caja una vez', () => {
    expect(outerBoxes(members)).toEqual(['svc:pedidos', 'svc:envios']);
  });
});

describe('boxSummary', () => {
  it('cuenta por tipo, en el orden del recorrido, con las DLQ al final', () => {
    const nodes = graph.nodes.filter((n) => n.id.startsWith('envios'));
    expect(boxSummary([...nodes].reverse())).toBe('1 servicio · 2 colas · 1 DLQ');
  });
});
