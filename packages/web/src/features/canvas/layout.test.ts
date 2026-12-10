import ElkBundled from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { urbanMove } from '../simulation/fixture.js';
import {
  FOLDED_HEIGHT,
  FOLDED_WIDTH,
  NO_DOMAIN,
  alignDlqs,
  buildElkGraph,
  gridLayout,
  membership,
  readLayout,
  routeOf,
} from './layout.js';
import type { LayoutMode } from './layoutModes.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

// El mismo ELK que en el navegador, pero sin worker: así se prueba la disposición de verdad.
const elk = new ElkBundled();
const graph = urbanMove.graph;
const layout = async (mode: LayoutMode) =>
  readLayout(await elk.layout(buildElkGraph(graph, mode)), graph);

describe('routeOf', () => {
  it('une los tramos de ELK en una sola ruta', () => {
    const route = routeOf({
      id: 'e1',
      sources: ['a:out'],
      targets: ['b:in'],
      sections: [
        {
          id: 's1',
          startPoint: { x: 0, y: 0 },
          bendPoints: [{ x: 50, y: 0 }],
          endPoint: { x: 50, y: 40 },
        },
        { id: 's2', startPoint: { x: 50, y: 40 }, endPoint: { x: 90, y: 40 } },
      ],
    });
    expect(route).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 40 },
      { x: 90, y: 40 },
    ]);
  });

  it('devuelve null si ELK no trazó la conexión', () => {
    expect(routeOf({ id: 'e1', sources: ['a:out'], targets: ['b:in'] })).toBeNull();
  });
});

describe('gridLayout', () => {
  it('coloca cada nodo en una posición distinta', () => {
    const positions = gridLayout(urbanMove.graph);
    const keys = new Set(Object.values(positions).map((p) => `${p.x},${p.y}`));
    expect(Object.keys(positions)).toHaveLength(urbanMove.graph.nodes.length);
    expect(keys.size).toBe(urbanMove.graph.nodes.length);
  });

  it('pone las aplicaciones a la izquierda de los buckets', () => {
    const positions = gridLayout(urbanMove.graph);
    expect(positions['app-usr']?.x).toBeLessThan(positions['s3-raw']?.x ?? 0);
  });
});

describe('layoutGraph por modo', () => {
  it.each(['kind', 'flow', 'domain'] as const)(
    '%s: coloca todos los recursos y traza todas las conexiones desde sus puertos',
    async (mode) => {
      const { positions, routes } = await layout(mode);
      expect(Object.keys(positions)).toHaveLength(graph.nodes.length);
      for (const e of graph.edges) {
        const route = routes[e.id];
        const source = positions[e.source];
        const target = positions[e.target];
        expect(route, e.id).toBeDefined();
        // La ruta sale del borde derecho del origen y llega al izquierdo del destino.
        expect(route?.[0]).toEqual({
          x: (source?.x ?? 0) + NODE_WIDTH,
          y: (source?.y ?? 0) + NODE_HEIGHT / 2,
        });
        expect(route?.at(-1)).toEqual({ x: target?.x ?? 0, y: (target?.y ?? 0) + NODE_HEIGHT / 2 });
      }
    },
  );

  it('por tipo: las colas, a la derecha de las APIs aunque una API las consuma', async () => {
    const { positions } = await layout('kind');
    expect(positions['q-hist']?.x).toBeGreaterThan(positions['svc-hist']?.x ?? Infinity);
  });

  it('por recorrido: menos conexiones hacia atrás que por tipo, y sin cajas', async () => {
    const backwards = ({ positions }: Awaited<ReturnType<typeof layout>>) =>
      graph.edges.filter((e) => (positions[e.target]?.x ?? 0) < (positions[e.source]?.x ?? 0))
        .length;
    const flow = await layout('flow');
    expect(backwards(flow)).toBeLessThan(backwards(await layout('kind')));
    expect(flow.groups).toEqual([]);
  });

  // Ningún tramo de la ruta va hacia la izquierda: el grafo no se corta en filas.
  const goesBack = (route: { x: number }[] = []) =>
    route.some((p, i) => i > 0 && p.x < (route[i - 1]?.x ?? 0) - 0.5);

  it('por recorrido: ninguna conexión vuelve hacia atrás', async () => {
    const { routes } = await layout('flow');
    for (const e of graph.edges) expect(goesBack(routes[e.id]), e.id).toBe(false);
  });

  it('por dominio: dentro de una caja ninguna conexión vuelve hacia atrás', async () => {
    const { routes } = await layout('domain');
    const group = new Map(graph.nodes.map((n) => [n.id, n.group ?? NO_DOMAIN]));
    const inner = graph.edges.filter((e) => group.get(e.source) === group.get(e.target));
    expect(inner.length).toBeGreaterThan(0);
    for (const e of inner) expect(goesBack(routes[e.id]), e.id).toBe(false);
  });

  it('por dominio: una caja por grupo que contiene a sus recursos', async () => {
    const { positions, groups } = await layout('domain');
    const domainOf = (n: (typeof graph.nodes)[number]) => n.group ?? NO_DOMAIN;
    expect(groups.map((g) => g.label).sort()).toEqual(
      [...new Set(graph.nodes.map(domainOf))].sort(),
    );
    for (const n of graph.nodes) {
      const p = positions[n.id];
      const box = groups.find((g) => g.label === domainOf(n));
      expect(box, n.id).toBeDefined();
      if (!box || !p) continue;
      expect(p.x).toBeGreaterThanOrEqual(box.x);
      expect(p.y).toBeGreaterThanOrEqual(box.y);
      expect(p.x + NODE_WIDTH).toBeLessThanOrEqual(box.x + box.width);
      expect(p.y + NODE_HEIGHT).toBeLessThanOrEqual(box.y + box.height);
    }
  });

  it('por dominio: las cajas no se solapan', async () => {
    const { groups } = await layout('domain');
    for (const a of groups) {
      for (const b of groups) {
        if (a === b) continue;
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart, `${a.label} / ${b.label}`).toBe(true);
      }
    }
  });
});

describe('casos límite de la disposición', () => {
  const node = (id: string, group?: string) => ({
    id,
    kind: 'queue' as const,
    label: id,
    ...(group === undefined ? {} : { group }),
  });
  const edge = (source: string, target: string) => ({
    id: `${source}>${target}`,
    source,
    target,
    origin: 'discovered' as const,
  });

  it('una conexión a un recurso desconocido no rompe la disposición', async () => {
    const small = { nodes: [node('a'), node('b')], edges: [edge('a', 'b'), edge('a', 'fantasma')] };
    for (const mode of ['kind', 'flow', 'domain'] as const) {
      const result = readLayout(await elk.layout(buildElkGraph(small, mode)), small);
      expect(Object.keys(result.routes), mode).toEqual(['a>b']);
    }
  });

  it('un id de recurso que parece de caja sigue siendo un recurso', async () => {
    const tricky = { nodes: [node('group:x'), node('b')], edges: [edge('group:x', 'b')] };
    const result = readLayout(await elk.layout(buildElkGraph(tricky, 'kind')), tricky);
    expect(Object.keys(result.positions).sort()).toEqual(['b', 'group:x']);
    expect(result.groups).toEqual([]);
  });

  it('las conexiones entre los mismos dos dominios comparten un solo cable', async () => {
    const g = {
      nodes: [node('a1', 'A'), node('a2', 'A'), node('b1', 'B'), node('b2', 'B')],
      edges: [edge('a1', 'b1'), edge('a2', 'b2')],
    };
    const elkGraph = buildElkGraph(g, 'domain');
    expect(elkGraph.edges).toHaveLength(1);
    const { routes } = readLayout(await elk.layout(elkGraph), g);
    const key = (p: { x: number; y: number }) => `${p.x},${p.y}`;
    const first = new Set((routes['a1>b1'] ?? []).map(key));
    const shared = (routes['a2>b2'] ?? []).filter((p) => first.has(key(p)));
    // Como mínimo, los dos extremos del cable: la salida de A y la entrada de B.
    expect(shared.length).toBeGreaterThanOrEqual(2);
  });

  it('un grupo vacío va a «Sin dominio»', async () => {
    const g = { nodes: [node('a', ''), node('b', 'Pagos')], edges: [edge('a', 'b')] };
    const result = readLayout(await elk.layout(buildElkGraph(g, 'domain')), g);
    expect(result.groups.map((b) => b.label).sort()).toEqual(['Pagos', NO_DOMAIN]);
    expect(result.routes['a>b']?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('por servicio', () => {
  it('cada DLQ queda a la altura de su cola, y su subcaja y su caja la siguen conteniendo', async () => {
    const before = await layout('service');
    const result = alignDlqs(before, graph);
    expect(result.positions['q-dlq']!.y).toBe(result.positions['q-hist']!.y);
    const box = new Map(result.groups.map((g) => [g.id, g]));
    const [outer, section] = membership(graph, 'service').get('q-dlq')!;
    for (const id of [section!, outer!]) {
      const b = box.get(id)!;
      const r = result.positions['q-dlq']!;
      expect(r.y >= b.y && r.y + NODE_HEIGHT <= b.y + b.height, id).toBe(true);
    }
  });

  const inside = (
    r: { x: number; y: number },
    b: { x: number; y: number; width: number; height: number },
  ) =>
    r.x >= b.x &&
    r.y >= b.y &&
    r.x + NODE_WIDTH <= b.x + b.width &&
    r.y + NODE_HEIGHT <= b.y + b.height;

  it('cada recurso está dentro de su subcaja, y cada subcaja dentro de su caja', async () => {
    const result = await layout('service');
    const members = membership(graph, 'service');
    const box = new Map(result.groups.map((g) => [g.id, g]));
    for (const n of graph.nodes) {
      const [outer, section] = members.get(n.id)!;
      expect(inside(result.positions[n.id]!, box.get(section!)!), n.label).toBe(true);
      expect(inside(result.positions[n.id]!, box.get(outer!)!), n.label).toBe(true);
      expect(box.get(section!)!.parent).toBe(outer);
    }
  });

  it('la cabecera de una caja cuenta también los recursos de sus subcajas', async () => {
    const result = await layout('service');
    const reservas = result.groups.find((g) => g.parent === null && g.label === 'Reservas')!;
    const sections = result.groups.filter((g) => g.parent === reservas.id);
    expect(reservas.count).toBe(sections.reduce((sum, s) => sum + s.count, 0));
    expect(sections.map((s) => s.label)).toContain('Publica');
  });

  it('las subcajas van en columnas: servicio, publica, colas, DLQ', async () => {
    const result = await layout('service');
    const historial = result.groups.find((g) => g.parent === null && g.label === 'Historial')!;
    const xs = result.groups
      .filter((g) => g.parent === historial.id)
      .sort((a, b) => a.x - b.x)
      .map((g) => g.label);
    expect(xs).toEqual(['Servicio', 'Colas', 'DLQ']);
  });

  it('ELK no traza conexiones: las traza el trazador propio', async () => {
    expect(Object.keys((await layout('service')).routes)).toEqual([]);
  });

  it('membership: ninguna caja en las formas sin cajas', () => {
    expect(membership(graph, 'flow').size).toBe(0);
    expect(membership(graph, 'domain').get(graph.nodes[0]!.id)).toHaveLength(1);
  });
});

describe('cajas plegadas', () => {
  it.each(['service', 'domain'] as const)(
    'en %s, una caja plegada es una tarjeta sin recursos dentro',
    async (mode) => {
      const members = membership(graph, mode);
      const box = members.get('q-dlq')![0]!;
      const folded = new Set([box]);
      const result = readLayout(
        await elk.layout(buildElkGraph(graph, mode, folded)),
        graph,
        folded,
      );
      const card = result.groups.find((g) => g.id === box)!;
      expect(card).toMatchObject({ folded: true, width: FOLDED_WIDTH, height: FOLDED_HEIGHT });
      expect(result.groups.some((g) => g.parent === box)).toBe(false);
      for (const [id, chain] of members) {
        expect(id in result.positions, id).toBe(chain[0] !== box);
      }
    },
  );
});
