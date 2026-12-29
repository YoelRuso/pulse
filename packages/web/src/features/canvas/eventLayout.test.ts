import type { Graph } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import urbanmove from '../simulation/fixtures/urbanmove.json' with { type: 'json' };
import { canvasRouting, type CanvasRect } from './canvasRoutes.js';
import { foldedBoxes, foldGraph } from './collapse.js';
import { BUS_HEIGHT, eventLayout } from './eventLayout.js';
import { BUS_ID, eventMembership } from './eventMap.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

const URBANMOVE = urbanmove.graph as Graph;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Una arquitectura con `services` servicios que publican y escuchan, repartidos en zonas. */
const manyServices = (services: number): Graph => ({
  nodes: Array.from({ length: services }, (_, i) => [
    { id: `s${i}`, kind: 'container' as const, label: `Servicio ${i}`, group: `Zona ${i % 7}` },
    { id: `t${i}`, kind: 'topic' as const, label: `t${i}` },
    { id: `q${i}`, kind: 'queue' as const, label: `q${i}` },
  ]).flat(),
  edges: Array.from({ length: services }, (_, i) => [
    { id: `p${i}`, source: `s${i}`, target: `t${i}`, origin: 'configured' as const },
    { id: `e${i}`, source: `t${i}`, target: `q${i}`, origin: 'discovered' as const },
    {
      id: `r${i}`,
      source: `q${i}`,
      target: `s${(i + 1) % services}`,
      origin: 'configured' as const,
    },
  ]).flat(),
});

describe.each([
  ['UrbanMove', URBANMOVE],
  ['40 servicios', manyServices(40)],
])('eventLayout con %s', (_name, graph) => {
  const layout = eventLayout(graph);
  const members = eventMembership(graph);
  const bus = layout.groups.find((g) => g.id === BUS_ID)!;
  const zones = layout.groups.filter((g) => g.id !== BUS_ID);
  const placed = Object.entries(layout.positions).map(([id, p]) => ({
    id,
    ...p,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  }));

  it('coloca todo lo que no va en el bus, sin que nada se monte', () => {
    const outside = graph.nodes.filter((n) => members.get(n.id)?.[0] !== BUS_ID);
    expect(placed.map((p) => p.id).sort()).toEqual(outside.map((n) => n.id).sort());
    const rects = [...placed, bus];
    rects.forEach((a, i) => {
      for (const b of rects.slice(i + 1)) expect(overlap(a, b), `${a.id} y ${b.id}`).toBe(false);
    });
    zones.forEach((a, i) => {
      for (const b of [...zones.slice(i + 1), bus]) {
        expect(overlap(a, b), `${a.id} y ${b.id}`).toBe(false);
      }
    });
  });

  it('cada recurso queda dentro de su zona', () => {
    for (const p of placed) {
      const zone = zones.find((z) => z.id === members.get(p.id)?.[0]);
      if (!zone) continue;
      expect(p.x).toBeGreaterThanOrEqual(zone.x);
      expect(p.y).toBeGreaterThanOrEqual(zone.y);
      expect(p.x + p.width).toBeLessThanOrEqual(zone.x + zone.width);
      expect(p.y + p.height).toBeLessThanOrEqual(zone.y + zone.height);
    }
  });

  it('las flechas del bus son rectas, de un borde a otro, y no pisan a nadie', () => {
    const view = foldGraph(graph, members, foldedBoxes(undefined, members, 'events'));
    const events = view.edges.filter((e) => e.source === BUS_ID || e.target === BUS_ID);
    expect(events.map((e) => e.id).sort()).toEqual(Object.keys(layout.fixed!.routes).sort());
    for (const e of events) {
      const route = layout.fixed!.routes[e.id]!;
      expect(route).toHaveLength(2);
      const [a, b] = [route[0]!, route[1]!];
      expect(a.x).toBe(b.x);
      expect([0, BUS_HEIGHT]).toContain(e.source === BUS_ID ? a.y : b.y);
      const line = { x: a.x, y: Math.min(a.y, b.y), width: 0, height: Math.abs(a.y - b.y) };
      for (const p of placed) expect(overlap(line, p), `${e.id} pisa ${p.id}`).toBe(false);
    }
  });
});

describe('eventLayout', () => {
  it('la aplicación de entrada va arriba, encima de lo que llama', () => {
    const { positions } = eventLayout(URBANMOVE);
    const app = positions['app-usr']!;
    expect(Math.min(...Object.values(positions).map((p) => p.y))).toBe(app.y);
    expect(positions['svc-res']!.y).toBeLessThan(0);
    expect(positions['svc-viaj']!.y).toBeLessThan(0);
  });

  it('quien publica y escucha tiene dos flechas separadas', () => {
    const { fixed } = eventLayout(manyServices(3));
    const xs = Object.entries(fixed!.routes)
      .filter(([id]) => id.includes('"s0"'))
      .map(([, route]) => route[0]!.x);
    expect(xs).toHaveLength(2);
    expect(Math.abs(xs[0]! - xs[1]!)).toBeGreaterThan(20);
  });

  it('una llamada directa no sale pegada a las flechas del bus', () => {
    // Dos zonas que publican y escuchan, en lados distintos, con una llamada entre ellas.
    const base = manyServices(6);
    const graph: Graph = {
      nodes: base.nodes.map((n) =>
        n.kind === 'container' ? { ...n, group: Number(n.id.slice(1)) < 3 ? 'A' : 'B' } : n,
      ),
      edges: [...base.edges, { id: 'directa', source: 's0', target: 's3', origin: 'configured' }],
    };
    const { positions, fixed, groups } = eventLayout(graph);
    expect(Math.sign(positions['s0']!.y)).not.toBe(Math.sign(positions['s3']!.y));
    const members = eventMembership(graph);
    const nodes: CanvasRect[] = [
      ...groups.map((g) => ({
        id: g.id,
        type: g.id === BUS_ID ? 'bus' : 'domain',
        position: { x: g.x, y: g.y },
        width: g.width,
        height: g.height,
      })),
      ...Object.entries(positions).map(([id, position]) => ({ id, type: 'resource', position })),
    ];
    const { edges } = foldGraph(graph, members, new Set([BUS_ID]));
    const { routes } = canvasRouting(edges, nodes, {}, members, {}, fixed);
    const direct = routes['directa']!;
    for (const end of [direct[0]!, direct.at(-1)!]) {
      for (const route of Object.values(fixed!.routes)) {
        for (const p of route) {
          if (p.y === end.y) expect(Math.abs(p.x - end.x)).toBeGreaterThanOrEqual(10);
        }
      }
    }
  });

  it('sin mensajería no hay bus, y sin recursos no falla', () => {
    const only: Graph = {
      nodes: [{ id: 'a', kind: 'bucket', label: 'a' }],
      edges: [],
    };
    expect(eventLayout(only).groups.map((g) => g.id)).toEqual(['zone:Sin dominio']);
    expect(eventLayout({ nodes: [], edges: [] })).toMatchObject({ positions: {}, groups: [] });
  });

  it('el trazador respeta las flechas del bus y traza las llamadas directas sin cruzarlo', () => {
    const layout = eventLayout(URBANMOVE);
    const members = eventMembership(URBANMOVE);
    const view = foldGraph(URBANMOVE, members, new Set([BUS_ID]));
    const nodes: CanvasRect[] = [
      ...layout.groups.map((g) => ({
        id: g.id,
        type: g.id === BUS_ID ? 'bus' : 'domain',
        position: { x: g.x, y: g.y },
        width: g.width,
        height: g.height,
      })),
      ...Object.entries(layout.positions).map(([id, position]) => ({
        id,
        type: 'resource',
        position,
      })),
    ];
    const { routes } = canvasRouting(view.edges, nodes, {}, members, {}, layout.fixed);
    const bus = layout.groups.find((g) => g.id === BUS_ID)!;
    for (const e of view.edges) {
      const route = routes[e.id]!;
      expect(route, e.id).toBeDefined();
      if (layout.fixed!.routes[e.id]) {
        expect(route).toBe(layout.fixed!.routes[e.id]);
        continue;
      }
      route.slice(1).forEach((p, i) => {
        const q = route[i]!;
        const line = {
          x: Math.min(p.x, q.x),
          y: Math.min(p.y, q.y),
          width: Math.abs(p.x - q.x),
          height: Math.abs(p.y - q.y),
        };
        expect(overlap(line, bus), `${e.id} cruza el bus`).toBe(false);
      });
    }
  });
});
