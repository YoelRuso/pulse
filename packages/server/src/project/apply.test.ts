import type { GraphNode, Topology } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { applyProject, matcher } from './apply.js';

const node = (label: string, over: Partial<GraphNode> = {}): GraphNode => ({
  id: `arn:aws:sqs:sa-east-1:210987654321:${label}`,
  kind: 'queue',
  label,
  ...over,
});

const edge = (source: GraphNode, target: GraphNode) => ({
  id: `${source.label}->${target.label}`,
  source: source.id,
  target: target.id,
  origin: 'discovered' as const,
});

const topologyOf = (nodes: GraphNode[], edges: Topology['graph']['edges'] = []): Topology => ({
  graph: { nodes, edges },
  issues: [],
  discoveredAt: '2026-12-08T10:00:00.000Z',
});

describe('matcher', () => {
  it('el comodín * encaja con cualquier tramo y no distingue mayúsculas', () => {
    const m = matcher(['Reservas-*']);
    expect(m(node('reservas-cola'))).toBe(true);
    expect(m(node('RESERVAS-x'))).toBe(true);
    expect(m(node('otra'))).toBe(false);
  });

  it('sin comodín exige el nombre entero', () => {
    const m = matcher(['pagos']);
    expect(m(node('pagos'))).toBe(true);
    expect(m(node('pagos-dlq'))).toBe(false);
    expect(m(node('mis-pagos'))).toBe(false);
  });

  it('compara también con el id', () => {
    const m = matcher(['arn:aws:sqs:*:pagos']);
    expect(m(node('pagos'))).toBe(true);
  });

  it('escapa los caracteres de expresión regular', () => {
    const m = matcher(['cola.fifo']);
    expect(m(node('cola.fifo'))).toBe(true);
    expect(m(node('colaXfifo'))).toBe(false);
  });

  it('una lista vacía no encaja con nada', () => {
    expect(matcher([])(node('a'))).toBe(false);
  });
});

describe('applyProject', () => {
  it('sin proyecto o sin configuración deja la topología igual', () => {
    const topology = topologyOf([node('a')]);
    expect(applyProject(topology, null)).toEqual(topology);
    expect(applyProject(topology, { name: 'p', config: null })).toEqual(topology);
  });

  it('añade el aviso del fichero a los de la topología', () => {
    const topology = { ...topologyOf([node('a')]), issues: [{ service: 'sqs', message: 'fallo' }] };
    const result = applyProject(topology, { name: 'p', config: null, issue: 'no vale' });
    expect(result.issues).toEqual([
      { service: 'sqs', message: 'fallo' },
      { service: 'pulse.config.json', message: 'no vale' },
    ]);
    expect(result.graph).toEqual(topology.graph);
  });

  it('include deja solo los recursos que encajan y las conexiones entre ellos', () => {
    const a = node('envios-a');
    const b = node('envios-b');
    const c = node('otra');
    const topology = topologyOf([a, b, c], [edge(a, b), edge(a, c), edge(c, b)]);
    const result = applyProject(topology, {
      name: 'p',
      config: { include: ['envios-*'] },
    });
    expect(result.graph.nodes.map((n) => n.label)).toEqual(['envios-a', 'envios-b']);
    expect(result.graph.edges.map((e) => e.id)).toEqual(['envios-a->envios-b']);
  });

  it('include que no encaja con nada vacía el grafo', () => {
    const a = node('a');
    const result = applyProject(topologyOf([a], [edge(a, a)]), {
      name: 'p',
      config: { include: ['zzz'] },
    });
    expect(result.graph).toEqual({ nodes: [], edges: [] });
  });

  it('groups fija el dominio con origen config y gana a la etiqueta', () => {
    const tagged = node('pagos-q', { group: 'Cobros', groupSource: 'tag' });
    const free = node('stock-q');
    const result = applyProject(topologyOf([tagged, free]), {
      name: 'p',
      config: { groups: { Pagos: ['pagos-*'] } },
    });
    expect(result.graph.nodes[0]).toMatchObject({ group: 'Pagos', groupSource: 'config' });
    expect(result.graph.nodes[1]?.group).toBeUndefined();
  });

  it('si un recurso encaja con varios dominios gana el primero del fichero', () => {
    const result = applyProject(topologyOf([node('pagos-q')]), {
      name: 'p',
      config: { groups: { Segundo: ['*'], Primero: ['pagos-*'] } },
    });
    expect(result.graph.nodes[0]?.group).toBe('Segundo');
    const swapped = applyProject(topologyOf([node('pagos-q')]), {
      name: 'p',
      config: { groups: { Primero: ['pagos-*'], Segundo: ['*'] } },
    });
    expect(swapped.graph.nodes[0]?.group).toBe('Primero');
  });

  it('include y groups se combinan, y no se muta la topología original', () => {
    const a = node('envios-a');
    const b = node('otra');
    const topology = topologyOf([a, b]);
    const result = applyProject(topology, {
      name: 'p',
      config: { include: ['envios-*'], groups: { Envíos: ['envios-*'] } },
    });
    expect(result.graph.nodes).toEqual([{ ...a, group: 'Envíos', groupSource: 'config' }]);
    expect(topology.graph.nodes).toEqual([a, b]);
  });
});
