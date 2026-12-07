import { describe, expect, it } from 'vitest';
import { urbanMove } from './fixture.js';

describe('fixture de UrbanMove', () => {
  const ids = new Set(urbanMove.graph.nodes.map((n) => n.id));
  const edges = new Set(urbanMove.graph.edges.map((e) => e.id));

  it('tiene los 5 escenarios de la maqueta', () => {
    expect(urbanMove.scenarios.map((s) => s.id)).toEqual(['res', 'exp', 'bat', 'err', 'mart']);
  });

  it('marca como DLQ solo la cola de mensajes fallidos', () => {
    expect(urbanMove.graph.nodes.filter((n) => n.dlq).map((n) => n.label)).toEqual([
      'historial-dlq',
    ]);
  });

  it('no repite ids de nodo', () => {
    expect(ids.size).toBe(urbanMove.graph.nodes.length);
  });

  it('todas las conexiones unen nodos que existen', () => {
    for (const e of urbanMove.graph.edges) {
      expect(ids, e.id).toContain(e.source);
      expect(ids, e.id).toContain(e.target);
    }
  });

  it('cada paso de cada escenario recorre una conexión del grafo', () => {
    for (const s of urbanMove.scenarios) {
      for (const step of s.steps) expect(edges, s.id).toContain(`${step.from}>${step.to}`);
    }
  });
});
