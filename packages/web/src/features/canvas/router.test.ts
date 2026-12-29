import { describe, expect, it } from 'vitest';
import type { Point, Route } from './edgePath.js';
import { routeEdges, simplify, STUB, type Obstacle, type Rect } from './router.js';

const W = 200;
const H = 60;
const node = (id: string, x: number, y: number): Obstacle => ({ id, x, y, width: W, height: H });
const out = (n: Rect): Point => ({ x: n.x + n.width, y: n.y + n.height / 2 });
const into = (n: Rect): Point => ({ x: n.x, y: n.y + n.height / 2 });

/** Si algún tramo de la ruta pasa por dentro del rectángulo. */
function crosses(route: Route, r: Rect): boolean {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    if (x2 > r.x && x1 < r.x + r.width && y2 > r.y && y1 < r.y + r.height) return true;
  }
  return false;
}

const orthogonal = (route: Route) =>
  route.every((p, i) => i === 0 || p.x === route[i - 1]!.x || p.y === route[i - 1]!.y);

describe('routeEdges', () => {
  it('sin nada en medio va recto', () => {
    const a = node('a', 0, 0);
    const b = node('b', 400, 0);
    const { e } = routeEdges(
      [{ id: 'e', source: 'a', target: 'b', from: out(a), to: into(b) }],
      [a, b],
    );
    expect(e).toEqual([out(a), into(b)]);
  });

  it('rodea un recurso que está en medio', () => {
    const a = node('a', 0, 0);
    const wall = node('wall', 300, -20);
    const b = node('b', 700, 0);
    const { e } = routeEdges(
      [{ id: 'e', source: 'a', target: 'b', from: out(a), to: into(b) }],
      [a, wall, b],
    );
    expect(e).toBeDefined();
    expect(orthogonal(e!)).toBe(true);
    expect(crosses(e!, wall)).toBe(false);
    expect(e![0]).toEqual(out(a));
    expect(e!.at(-1)).toEqual(into(b));
  });

  it('una conexión que vuelve hacia atrás sale y entra por el lado correcto', () => {
    const a = node('a', 600, 0);
    const b = node('b', 0, 200);
    const { e } = routeEdges(
      [{ id: 'e', source: 'a', target: 'b', from: out(a), to: into(b) }],
      [a, b],
    );
    expect(e![1]!.x).toBeGreaterThanOrEqual(out(a).x + STUB);
    // El último tramo entra hacia la derecha.
    expect(e!.at(-2)).toMatchObject({ y: into(b).y });
    expect(e!.at(-2)!.x).toBeLessThanOrEqual(into(b).x - STUB);
    expect(crosses(e!, a)).toBe(false);
    expect(crosses(e!, b)).toBe(false);
  });

  it('rodea la caja de otro dominio, pero no la suya', () => {
    const a = node('a', 0, 0);
    const b = node('b', 0, 600);
    const own = {
      id: 'group:A',
      x: -20,
      y: -48,
      width: 240,
      height: 128,
      contains: new Set(['a']),
    };
    const other = {
      id: 'group:C',
      x: -100,
      y: 250,
      width: 900,
      height: 200,
      contains: new Set(['c']),
    };
    const target = {
      id: 'group:B',
      x: -20,
      y: 552,
      width: 240,
      height: 128,
      contains: new Set(['b']),
    };
    const { e } = routeEdges(
      [{ id: 'e', source: 'a', target: 'b', from: out(a), to: into(b) }],
      [a, b, own, other, target],
    );
    expect(crosses(e!, other)).toBe(false);
    expect(orthogonal(e!)).toBe(true);
  });

  it('en pasillos estrechos reintenta con margen reducido sin atravesar recursos', () => {
    // Dos recursos apilados con solo 20 px entre ellos (menor que 2 * NODE_PAD = 28 px) y un
    // obstáculo en medio: no debe caer en `stairs` ni atravesar el nodo intermedio.
    const top = node('top', 0, 0);
    const middle = node('middle', 0, 150);
    const blocker = node('blocker', 100, 300);
    const target = node('target', 100, 380);
    const { e } = routeEdges(
      [
        {
          id: 'e',
          source: 'top',
          target: 'target',
          from: { x: top.x + W / 2, y: top.y + H },
          to: { x: target.x + W / 2, y: target.y },
          fromSide: 'bottom',
          toSide: 'top',
        },
      ],
      [top, middle, blocker, target],
    );
    expect(e).toBeDefined();
    expect(orthogonal(e!)).toBe(true);
    expect(crosses(e!, middle)).toBe(false);
    expect(crosses(e!, blocker)).toBe(false);
  });

  it('dos conexiones de orígenes distintos no comparten carril', () => {
    const a = node('a', 0, 0);
    const c = node('c', 0, 100);
    const b = node('b', 600, 50);
    const routes = routeEdges(
      [
        { id: 'ab', source: 'a', target: 'b', from: out(a), to: into(b) },
        { id: 'cb', source: 'c', target: 'b', from: out(c), to: into(b) },
      ],
      [a, b, c],
    );
    const verticalX = (r: Route) =>
      r.filter((p, i) => i > 0 && p.x === r[i - 1]!.x).map((p) => p.x);
    // Bajan por carriles verticales distintos, salvo el último tramo hasta el destino.
    const shared = verticalX(routes.ab!).filter((x) => verticalX(routes.cb!).includes(x));
    expect(shared.length).toBeLessThanOrEqual(1);
  });

  it('dos conexiones del mismo origen también se separan cuando hay carriles libres', () => {
    const src = node('src', 0, 0);
    const dst1 = node('dst1', 320, 220);
    const dst2 = node('dst2', 320, 340);
    const routes = routeEdges(
      [
        {
          id: 'e1',
          source: 'src',
          target: 'dst1',
          from: { x: src.x + W, y: src.y + 20 },
          to: into(dst1),
        },
        {
          id: 'e2',
          source: 'src',
          target: 'dst2',
          from: { x: src.x + W, y: src.y + 40 },
          to: into(dst2),
        },
      ],
      [src, dst1, dst2],
    );
    const verticalXs = (r: Route) =>
      r.filter((p, i) => i > 0 && p.x === r[i - 1]!.x).map((p) => p.x);
    const shared = verticalXs(routes.e1!).filter((x) => verticalXs(routes.e2!).includes(x));
    expect(shared).toEqual([]);
  });

  it('una arquitectura mediana se traza deprisa', () => {
    const nodes: Obstacle[] = [];
    for (let col = 0; col < 6; col++) {
      for (let row = 0; row < 5; row++) nodes.push(node(`n${col}-${row}`, col * 300, row * 100));
    }
    const requests = nodes.slice(0, 25).map((n, i) => {
      const t = nodes[(i * 7 + 5) % nodes.length]!;
      return { id: `e${i}`, source: n.id, target: t.id, from: out(n), to: into(t) };
    });
    const t0 = performance.now();
    const routes = routeEdges(requests, nodes);
    const elapsed = performance.now() - t0;
    expect(Object.keys(routes)).toHaveLength(25);
    expect(elapsed).toBeLessThan(500);
  });
});

describe('simplify', () => {
  it('quita los puntos repetidos y los que están en un tramo recto', () => {
    expect(
      simplify([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 10 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ]);
  });

  it('no se monta en una ruta que ya estaba puesta', () => {
    const request = {
      id: 'e',
      source: 'a',
      target: 'b',
      from: { x: 0, y: 0 },
      to: { x: 300, y: 200 },
    };
    const free = routeEdges([request], []).e!;
    // Una ruta fija justo por donde iría.
    const { e } = routeEdges([request], [], [free.slice(1, -1)]);
    const vertical = (route: typeof free) =>
      route.slice(1).find((p, i) => p.x === route[i]!.x && Math.abs(p.y - route[i]!.y) > 50)!.x;
    expect(Math.abs(vertical(e!) - vertical(free))).toBeGreaterThanOrEqual(10);
  });
});
