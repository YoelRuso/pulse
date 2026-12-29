import type { Graph, GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { focusPath } from './focusPath.js';

const KINDS: Record<string, GraphNode['kind']> = {
  s: 'container',
  t: 'topic',
  b: 'eventbus',
  q: 'queue',
};
/** El tipo sale de la primera letra: `s1` es un servicio; `q1-dlq`, una DLQ. */
const graphOf = (...edges: string[]): Graph => {
  const pairs = edges.map((e) => e.split('>') as [string, string]);
  return {
    nodes: [...new Set(pairs.flat())].map((id) => ({
      id,
      kind: KINDS[id[0]!]!,
      label: id,
      ...(id.endsWith('-dlq') ? { dlq: true } : {}),
    })),
    edges: pairs.map(([source, target]) => ({
      id: `${source}->${target}`,
      source,
      target,
      origin: 'discovered',
    })),
  };
};
const SHOP = graphOf(
  's1>t1',
  's2>t2',
  's5>t1',
  't1>q1',
  't2>q1',
  't1>q2',
  'q1>s3',
  'q2>s4',
  'q1>q1-dlq',
  's4>s6',
  's6>t2',
);
const sorted = (set: ReadonlySet<string>) => [...set].sort();

describe('focusPath', () => {
  it('de quien escucha, sube hasta quien publica, sin lo que otros leen del mismo tópico', () => {
    const { nodes, edges } = focusPath(SHOP, ['s3']);
    expect(sorted(nodes)).toEqual(['q1', 's1', 's2', 's3', 's5', 's6', 't1', 't2']);
    expect(edges.has('t1>q2')).toBe(false);
    expect(edges.has('q1>q1-dlq')).toBe(false);
  });

  it('de quien publica, baja hasta el siguiente servicio y se para ahí', () => {
    const { nodes, edges } = focusPath(SHOP, ['s1']);
    expect(sorted(nodes)).toEqual(['q1', 'q2', 's1', 's3', 's4', 't1']);
    expect(sorted(edges)).toEqual(['q1>s3', 'q2>s4', 's1>t1', 't1>q1', 't1>q2']);
  });

  it('una llamada directa llega solo a su vecino', () => {
    const { nodes } = focusPath(SHOP, ['s6']);
    expect(nodes.has('s4')).toBe(true);
    // Lo que llega a s4 ya no es camino de s6.
    expect(nodes.has('q2')).toBe(false);
  });

  it('a la DLQ se llega desde su cola, y desde ella se ve de dónde viene', () => {
    expect(focusPath(SHOP, ['q1']).edges.has('q1>q1-dlq')).toBe(true);
    const { nodes } = focusPath(SHOP, ['q1-dlq']);
    expect(nodes.has('s1')).toBe(true);
    expect(nodes.has('s3')).toBe(false);
  });

  it('atraviesa varios saltos dentro del bus y aguanta un ciclo', () => {
    const { nodes } = focusPath(graphOf('s1>b1', 'b1>t1', 't1>b1', 't1>q1', 'q1>s2'), ['s1']);
    expect(sorted(nodes)).toEqual(['b1', 'q1', 's1', 's2', 't1']);
  });

  it('un recurso que ya no está solo se ilumina a sí mismo', () => {
    expect(focusPath(SHOP, ['nadie'])).toEqual({ nodes: new Set(['nadie']), edges: new Set() });
  });
});
