import type { GraphNode, ProjectConfig, Topology } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { applyProject, extraGraphNode, matcher } from './apply.js';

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

describe('extraGraphNode', () => {
  it('por defecto es un contenedor y su etiqueta es el id', () => {
    expect(extraGraphNode({ id: 'redis' })).toEqual({
      id: 'pulse:node/redis',
      kind: 'container',
      label: 'redis',
    });
  });

  it('lleva la URL de salud en resource y el dominio con origen config', () => {
    expect(
      extraGraphNode({
        id: 'api',
        kind: 'app',
        label: 'API de envíos',
        health: 'http://localhost:8081/health',
        group: 'Envíos',
      }),
    ).toEqual({
      id: 'pulse:node/api',
      kind: 'app',
      label: 'API de envíos',
      resource: 'http://localhost:8081/health',
      group: 'Envíos',
      groupSource: 'config',
    });
  });
});

describe('applyProject: nodos y conexiones propios', () => {
  const apply = (topology: Topology, config: ProjectConfig) =>
    applyProject(topology, { name: 'p', config });

  it('añade los nodos propios al final', () => {
    const a = node('a');
    const result = apply(topologyOf([a]), {
      extraNodes: [{ id: 'api' }, { id: 'db', kind: 'app' }],
    });
    expect(result.graph.nodes.map((n) => n.id)).toEqual([a.id, 'pulse:node/api', 'pulse:node/db']);
    expect(result.graph.nodes[2]?.kind).toBe('app');
  });

  it('include no filtra los nodos propios', () => {
    const result = apply(topologyOf([node('envios-a'), node('otra')]), {
      include: ['envios-*'],
      extraNodes: [{ id: 'api' }],
    });
    expect(result.graph.nodes.map((n) => n.label)).toEqual(['envios-a', 'api']);
  });

  it('una conexión entre un nodo propio y un recurso por nombre', () => {
    const q = node('envios-q');
    const result = apply(topologyOf([q]), {
      extraNodes: [{ id: 'api' }],
      extraEdges: [{ source: 'api', target: 'envios-q' }],
    });
    expect(result.graph.edges).toEqual([
      {
        id: `configured:pulse:node/api->${q.id}`,
        source: 'pulse:node/api',
        target: q.id,
        origin: 'configured',
      },
    ]);
    expect(result.issues).toEqual([]);
  });

  it('resuelve un extremo por ARN', () => {
    const q = node('envios-q');
    const result = apply(topologyOf([q]), {
      extraNodes: [{ id: 'api' }],
      extraEdges: [{ source: q.id, target: 'api' }],
    });
    expect(result.graph.edges[0]).toMatchObject({ source: q.id, target: 'pulse:node/api' });
  });

  it('entre dos nodos propios', () => {
    const result = apply(topologyOf([]), {
      extraNodes: [{ id: 'a' }, { id: 'b' }],
      extraEdges: [{ source: 'a', target: 'b' }],
    });
    expect(result.graph.edges.map((e) => e.id)).toEqual(['configured:pulse:node/a->pulse:node/b']);
  });

  it('un id de extraNodes gana a un recurso con ese mismo nombre', () => {
    const result = apply(topologyOf([node('api')]), {
      extraNodes: [{ id: 'api' }, { id: 'db' }],
      extraEdges: [{ source: 'api', target: 'db' }],
    });
    expect(result.graph.edges[0]).toMatchObject({
      source: 'pulse:node/api',
      target: 'pulse:node/db',
    });
  });

  it('un nombre que llevan dos recursos no se adivina: aviso y sin conexión', () => {
    const one = node('dup');
    const two = {
      ...node('dup'),
      id: 'arn:aws:sns:sa-east-1:210987654321:dup',
      kind: 'topic' as const,
    };
    const result = apply(topologyOf([one, two]), {
      extraNodes: [{ id: 'api' }],
      extraEdges: [{ source: 'api', target: 'dup' }],
    });
    expect(result.graph.edges).toEqual([]);
    expect(result.issues).toEqual([
      {
        service: 'pulse.config.json',
        message: 'extraEdges.0: no hay ningún recurso «dup» (o hay varios con ese nombre)',
      },
    ]);
  });

  it('un extremo que no existe da aviso con el índice y las demás conexiones siguen', () => {
    const q = node('q');
    const result = apply(topologyOf([q]), {
      extraNodes: [{ id: 'api' }],
      extraEdges: [
        { source: 'api', target: 'q' },
        { source: 'fantasma', target: 'q' },
        { source: 'q', target: 'otro-fantasma' },
      ],
    });
    expect(result.graph.edges).toHaveLength(1);
    expect(result.issues.map((i) => i.message)).toEqual([
      'extraEdges.1: no hay ningún recurso «fantasma» (o hay varios con ese nombre)',
      'extraEdges.2: no hay ningún recurso «otro-fantasma» (o hay varios con ese nombre)',
    ]);
  });

  it('no duplica una conexión repetida ni una ya descubierta', () => {
    const a = node('a');
    const b = node('b');
    const result = apply(topologyOf([a, b], [edge(a, b)]), {
      extraNodes: [{ id: 'api' }],
      extraEdges: [
        { source: 'a', target: 'b' },
        { source: 'api', target: 'a' },
        { source: 'api', target: 'a' },
      ],
    });
    expect(result.graph.edges.map((e) => e.origin)).toEqual(['discovered', 'configured']);
  });

  it('la dirección importa: la inversa de una conexión es otra', () => {
    const result = apply(topologyOf([]), {
      extraNodes: [{ id: 'a' }, { id: 'b' }],
      extraEdges: [
        { source: 'a', target: 'b' },
        { source: 'b', target: 'a' },
      ],
    });
    expect(result.graph.edges).toHaveLength(2);
  });

  it('conserva los avisos de la topología al añadir los suyos', () => {
    const topology = { ...topologyOf([]), issues: [{ service: 'sqs', message: 'fallo' }] };
    const result = apply(topology, { extraEdges: [{ source: 'x', target: 'y' }] });
    expect(result.issues.map((i) => i.service)).toEqual(['sqs', 'pulse.config.json']);
  });

  it('groups no pisa el group propio de un nodo, pero sí da dominio a uno sin group', () => {
    const result = apply(topologyOf([]), {
      groups: { Todos: ['*'] },
      extraNodes: [{ id: 'con', group: 'Propio' }, { id: 'sin' }],
    });
    expect(result.graph.nodes.map((n) => n.group)).toEqual(['Propio', 'Todos']);
  });

  it('no muta la topología original', () => {
    const topology = topologyOf([node('a')]);
    apply(topology, { extraNodes: [{ id: 'api' }], extraEdges: [{ source: 'api', target: 'a' }] });
    expect(topology.graph.nodes).toHaveLength(1);
    expect(topology.graph.edges).toEqual([]);
  });
});
