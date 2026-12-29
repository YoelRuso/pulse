// Trazador de conexiones propio: rutas en ángulo recto que rodean los recursos y las cajas de otros
// dominios. ELK traza bien el reparto inicial, pero no sabe nada de lo que el usuario mueve
// después ni de las cajas cuando una conexión salta de un dominio a otro; esto sí.
//
// Cómo funciona: los bordes de los obstáculos (inflados con un margen), los puntos de salida y
// llegada y los huecos entre ellos dan una rejilla irregular de carriles. Sobre ella se busca con
// A* el camino más corto, contando cada giro como un tramo extra: así sale la ruta con menos
// esquinas que no atraviesa nada. Puro, sin React, para probarlo solo.
import type { Point, Route } from './edgePath.js';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RouteRequest {
  id: string;
  /** Recurso de origen y de destino: sus cajas de dominio no estorban a esta conexión. */
  source: string;
  target: string;
  /** Punto de salida (en un borde del origen) y de llegada (en un borde del destino). */
  from: Point;
  to: Point;
  /** Lado por el que sale del origen; por defecto, el derecho. */
  fromSide?: Side | undefined;
  /** Lado por el que entra en el destino; por defecto, el izquierdo. */
  toSide?: Side | undefined;
}

/** Lado de un recurso, como dirección hacia fuera: derecha, abajo, izquierda, arriba. */
export type Side = 'right' | 'bottom' | 'left' | 'top';
const SIDES: readonly Side[] = ['right', 'bottom', 'left', 'top'];

export interface Obstacle extends Rect {
  id: string;
  /** Una caja de dominio: no estorba a las conexiones que salen o llegan a algo de dentro. */
  contains?: ReadonlySet<string>;
}

/** Hueco que se deja alrededor de cada recurso. */
export const NODE_PAD = 14;
/** Hueco alrededor de las cajas: las conexiones pasan por el pasillo entre ellas. */
export const BOX_PAD = 10;
/** Márgenes reducidos para pasillos estrechos antes de rendirse con `stairs`. */
const TIGHT_NODE_PAD = 4;
const TIGHT_BOX_PAD = 4;
const TIGHT_STUB = 10;
/** Tramo recto al salir de un recurso y al llegar al siguiente, antes del primer giro. */
export const STUB = 20;
/** Lo que cuesta un giro, en píxeles de recorrido: prefiere rodeos cortos a escaleras. */
const BEND_COST = 60;
/** Distancia mínima deseable entre carriles paralelos para que no parezcan un solo cable. */
const MIN_LANE_GAP = 10;
/** Lo que cuesta, por píxel, ir por un carril que ya usa una conexión de otro origen. */
const SHARE_COST = 5;
/** Lo que cuesta, por píxel, compartir carril con otra conexión del mismo origen. */
const SAME_SOURCE_SHARE_COST = 2.5;
/** Lo que cuesta, por píxel, ir pegado (< MIN_LANE_GAP) a otro carril ya usado. */
const NEAR_COST = 3;
/** Coste fijo por tramo solapado o demasiado pegado, para preferir un carril limpio cercano. */
const LANE_CONFLICT_BONUS = 30;

type Dir = 0 | 1 | 2 | 3; // derecha, abajo, izquierda, arriba
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

const inflate = (r: Rect, pad: number): Rect => ({
  x: r.x - pad,
  y: r.y - pad,
  width: r.width + 2 * pad,
  height: r.height + 2 * pad,
});

/** Estrictamente dentro: el borde (ya inflado) es un carril válido. */
const inside = (r: Rect, x: number, y: number) =>
  x > r.x + 0.5 && x < r.x + r.width - 0.5 && y > r.y + 0.5 && y < r.y + r.height - 0.5;

/** Valores únicos y ordenados, repartiendo hasta 3 carriles interiores en los pasillos anchos. */
function lanes(values: number[]): number[] {
  const sorted = [...new Set(values.map((v) => Math.round(v)))].sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const v = sorted[i]!;
    out.push(v);
    const next = sorted[i + 1];
    if (next === undefined) continue;
    const gap = next - v;
    const splits = gap >= 72 ? 4 : gap >= 48 ? 3 : gap >= 24 ? 2 : 1;
    for (let k = 1; k < splits; k++) out.push(Math.round(v + (gap * k) / splits));
  }
  return out;
}

/** Primer índice cuyo valor es mayor o igual que `v` (los valores van ordenados). */
function firstAbove(values: readonly number[], v: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid]! < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Montículo binario mínimo de pares (prioridad, valor). */
class Heap {
  private keys: number[] = [];
  private values: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, value: number) {
    const k = this.keys;
    const v = this.values;
    let i = k.length;
    k.push(key);
    v.push(value);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p]! <= key) break;
      k[i] = k[p]!;
      v[i] = v[p]!;
      i = p;
    }
    k[i] = key;
    v[i] = value;
  }
  pop(): number {
    const k = this.keys;
    const v = this.values;
    const top = v[0]!;
    const lastK = k.pop()!;
    const lastV = v.pop()!;
    if (k.length > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= k.length) break;
        const r = l + 1;
        const c = r < k.length && k[r]! < k[l]! ? r : l;
        if (k[c]! >= lastK) break;
        k[i] = k[c]!;
        v[i] = v[c]!;
        i = c;
      }
      k[i] = lastK;
      v[i] = lastV;
    }
    return top;
  }
}

/** Quita los puntos repetidos y los que están en medio de un tramo recto. */
export function simplify(route: Route): Route {
  const out: Point[] = [];
  for (const p of route) {
    const last = out.at(-1);
    if (last && last.x === p.x && last.y === p.y) continue;
    const prev = out.at(-2);
    if (
      prev &&
      last &&
      ((prev.x === last.x && last.x === p.x) || (prev.y === last.y && last.y === p.y))
    ) {
      out[out.length - 1] = p;
      continue;
    }
    out.push(p);
  }
  return out;
}

/** El punto a un tramo recto de `p`, hacia fuera por `side`. */
export function stub(p: Point, side: Side, distance = STUB): Point {
  const d = SIDES.indexOf(side);
  return { x: Math.round(p.x + DX[d]! * distance), y: Math.round(p.y + DY[d]! * distance) };
}

/** Ruta en escalera, sin mirar obstáculos: por si no hay camino. */
function stairs(from: Point, to: Point, fromSide: Side, toSide: Side): Route {
  const a = stub(from, fromSide);
  const b = stub(to, toSide);
  if (fromSide !== 'right' || toSide !== 'left') {
    // Por el lado que toque: del tramo de salida al de llegada con un solo codo.
    const vertical = fromSide === 'top' || fromSide === 'bottom';
    const corner = vertical ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
    return simplify([from, a, corner, b, to]);
  }
  if (a.x <= b.x) {
    const mid = Math.round((a.x + b.x) / 2);
    return simplify([from, { x: mid, y: from.y }, { x: mid, y: to.y }, to]);
  }
  const midY = Math.round((from.y + to.y) / 2);
  return simplify([from, a, { x: a.x, y: midY }, { x: b.x, y: midY }, b, to]);
}

interface InflatedObstacle extends Obstacle {
  box: Rect;
}

interface RoutingGrid {
  xs: number[];
  ys: number[];
  nearX: number[][];
  nearY: number[][];
  xIndex: Map<number, number>;
  yIndex: Map<number, number>;
  W: number;
  H: number;
  rects: InflatedObstacle[];
  baseCells: Int16Array;
  baseSegs: Int16Array;
  used: Map<number, Set<string>>;
  stubLen: number;
}

/** Para cada índice de carril, los vecinos a menos de `MIN_LANE_GAP` px. */
function nearbyLanes(coords: readonly number[]): number[][] {
  return coords.map((v, i) => {
    const out: number[] = [];
    for (let k = i - 1; k >= 0 && v - coords[k]! < MIN_LANE_GAP; k--) out.push(k);
    for (let k = i + 1; k < coords.length && coords[k]! - v < MIN_LANE_GAP; k++) out.push(k);
    return out;
  });
}

function coverRect(
  xs: readonly number[],
  ys: readonly number[],
  W: number,
  H: number,
  r: Rect,
  sign: 1 | -1,
  cells: Int16Array,
  segs: Int16Array,
): void {
  const i0 = firstAbove(xs, r.x);
  const i1 = firstAbove(xs, r.x + r.width);
  const j0 = firstAbove(ys, r.y);
  const j1 = firstAbove(ys, r.y + r.height);
  for (let j = Math.max(0, j0 - 1); j < Math.min(H, j1 + 1); j++) {
    for (let i = Math.max(0, i0 - 1); i < Math.min(W, i1 + 1); i++) {
      const p = j * W + i;
      const x = xs[i]!;
      const y = ys[j]!;
      if (inside(r, x, y)) cells[p]! += sign;
      if (i + 1 < W && inside(r, (x + xs[i + 1]!) / 2, y)) segs[p * 2]! += sign;
      if (j + 1 < H && inside(r, x, (y + ys[j + 1]!) / 2)) segs[p * 2 + 1]! += sign;
    }
  }
}

/** Con más rutas ya puestas que estas, los carriles de al lado harían la rejilla enorme. */
const MANY_DRAWN = 80;

/** De quién son los carriles de una ruta que ya estaba puesta: de nadie que se vaya a trazar. */
const DRAWN = '';

/** Apunta como usados los carriles por los que pasa una ruta ya puesta. */
function markUsed(
  xs: readonly number[],
  ys: readonly number[],
  route: Route,
  used: Map<number, Set<string>>,
): void {
  const W = xs.length;
  for (let k = 1; k < route.length; k++) {
    const a = route[k - 1]!;
    const b = route[k]!;
    const flat = Math.abs(a.y - b.y) < 0.5;
    const [along, across] = flat ? [xs, ys] : [ys, xs];
    const [from, to] = flat ? [a.x, b.x] : [a.y, b.y];
    const lane = firstAbove(across, Math.round(flat ? a.y : a.x));
    const end = firstAbove(along, Math.round(Math.max(from, to)));
    for (let i = firstAbove(along, Math.round(Math.min(from, to))); i < end; i++) {
      const key = flat ? (lane * W + i) * 2 : (i * W + lane) * 2 + 1;
      used.set(key, (used.get(key) ?? new Set()).add(DRAWN));
    }
  }
}

function buildGrid(
  requests: readonly RouteRequest[],
  obstacles: readonly Obstacle[],
  nodePad: number,
  boxPad: number,
  stubLen: number,
  drawn: readonly Route[],
): RoutingGrid {
  const rects: InflatedObstacle[] = obstacles.map((o) => ({
    ...o,
    box: inflate(o, o.contains ? boxPad : nodePad),
  }));
  // Junto a cada ruta puesta, un carril libre a cada lado; con muchas ya hay de sobra entre ellas.
  const beside = (at: number) =>
    drawn.length > MANY_DRAWN ? [at] : [at - MIN_LANE_GAP, at, at + MIN_LANE_GAP];
  const xs = lanes([
    ...rects.flatMap((r) => [r.box.x, r.box.x + r.box.width]),
    ...requests.flatMap((r) => [
      stub(r.from, r.fromSide ?? 'right', stubLen).x,
      stub(r.to, r.toSide ?? 'left', stubLen).x,
    ]),
    ...drawn.flatMap((route) => route.flatMap((p) => beside(p.x))),
  ]);
  const ys = lanes([
    ...rects.flatMap((r) => [r.box.y, r.box.y + r.box.height]),
    ...requests.flatMap((r) => [
      stub(r.from, r.fromSide ?? 'right', stubLen).y,
      stub(r.to, r.toSide ?? 'left', stubLen).y,
    ]),
    ...drawn.flatMap((route) => route.flatMap((p) => beside(p.y))),
  ]);
  const W = xs.length;
  const H = ys.length;
  const baseCells = new Int16Array(W * H);
  const baseSegs = new Int16Array(W * H * 2);
  for (const r of rects) coverRect(xs, ys, W, H, r.box, 1, baseCells, baseSegs);
  const used = new Map<number, Set<string>>();
  for (const route of drawn) markUsed(xs, ys, route, used);
  return {
    xs,
    ys,
    nearX: nearbyLanes(xs),
    nearY: nearbyLanes(ys),
    xIndex: new Map(xs.map((x, i) => [x, i])),
    yIndex: new Map(ys.map((y, i) => [y, i])),
    W,
    H,
    rects,
    baseCells,
    baseSegs,
    used,
    stubLen,
  };
}

function solveEdge(grid: RoutingGrid, req: RouteRequest): Route | null {
  const { xs, ys, nearX, nearY, xIndex, yIndex, W, H, rects, baseCells, baseSegs, used, stubLen } =
    grid;
  const segKey = (p: number, dir: Dir) =>
    dir === 0 || dir === 1 ? p * 2 + (dir & 1) : (p - (dir === 2 ? 1 : W)) * 2 + (dir & 1);
  const nearUsed = (i: number, j: number, dir: Dir): boolean => {
    if (dir === 0 || dir === 2) {
      const i0 = dir === 0 ? i : i - 1;
      for (const ny of nearY[j]!) if (used.has((ny * W + i0) * 2)) return true;
      return false;
    }
    const j0 = dir === 1 ? j : j - 1;
    for (const nx of nearX[i]!) if (used.has((j0 * W + nx) * 2 + 1)) return true;
    return false;
  };

  // El origen y el destino también estorban: la ruta sale y entra por su tramo recto, que
  // queda fuera, y no puede cruzarlos por en medio. Sus cajas de dominio, no.
  const cells = baseCells.slice();
  const segs = baseSegs.slice();
  for (const r of rects) {
    if (r.contains && (r.contains.has(req.source) || r.contains.has(req.target))) {
      coverRect(xs, ys, W, H, r.box, -1, cells, segs);
    }
  }
  const fromSide = req.fromSide ?? 'right';
  const toSide = req.toSide ?? 'left';
  const start = stub(req.from, fromSide, stubLen);
  const goal = stub(req.to, toSide, stubLen);
  // Se sale hacia fuera del origen y se entra hacia dentro del destino.
  const startDir = SIDES.indexOf(fromSide) as Dir;
  const arriveDir = ((SIDES.indexOf(toSide) + 2) & 3) as Dir;
  const sx = xIndex.get(start.x);
  const sy = yIndex.get(start.y);
  const gx = xIndex.get(goal.x);
  const gy = yIndex.get(goal.y);
  if (sx === undefined || sy === undefined || gx === undefined || gy === undefined) return null;
  const startP = sy * W + sx;
  const goalP = gy * W + gx;

  // Un punto está libre si no cae dentro de nada; el inicio y el final, siempre.
  const free = (q: number) => q === startP || q === goalP || cells[q] === 0;

  const best = new Float64Array(W * H * 4).fill(Infinity);
  const from = new Int32Array(W * H * 4).fill(-1);
  const heap = new Heap();
  const h = (p: number) =>
    Math.abs(xs[p % W]! - goal.x) + Math.abs(ys[Math.floor(p / W)]! - goal.y);
  const startState = startP * 4 + startDir;
  best[startState] = 0;
  heap.push(h(startP), startState);
  let reached = -1;
  while (heap.size > 0) {
    const state = heap.pop();
    const p = state >> 2;
    const dir = (state & 3) as Dir;
    const cost = best[state]!;
    if (p === goalP) {
      reached = state;
      break;
    }
    const i = p % W;
    const j = Math.floor(p / W);
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
      // No se da media vuelta.
      if (d === ((dir + 2) & 3)) continue;
      const ni = i + DX[d]!;
      const nj = j + DY[d]!;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const q = nj * W + ni;
      if (!free(q)) continue;
      // Si el inicio o el final quedan dentro de algo (recursos muy juntos), se deja salir.
      const trapped = (p === startP && cells[startP]! > 0) || (q === goalP && cells[goalP]! > 0);
      if (segs[segKey(p, d)]! > 0 && !trapped) continue;
      const length = Math.abs(xs[ni]! - xs[i]!) + Math.abs(ys[nj]! - ys[j]!);
      const others = used.get(segKey(p, d));
      const sameSourceOnly = others !== undefined && others.size === 1 && others.has(req.source);
      let laneMultiplier = 1;
      let laneBonus = 0;
      if (others) {
        laneMultiplier = 1 + (sameSourceOnly ? SAME_SOURCE_SHARE_COST : SHARE_COST);
        laneBonus = LANE_CONFLICT_BONUS;
      } else if (nearUsed(i, j, d)) {
        laneMultiplier = 1 + NEAR_COST;
        laneBonus = LANE_CONFLICT_BONUS;
      }
      // Al destino se entra de frente: llegar en otra dirección es un giro más.
      const arrival = q === goalP && d !== arriveDir ? BEND_COST : 0;
      const step = length * laneMultiplier + laneBonus + (d === dir ? 0 : BEND_COST) + arrival;
      const next = q * 4 + d;
      if (cost + step < best[next]!) {
        best[next] = cost + step;
        from[next] = state;
        heap.push(cost + step + h(q), next);
      }
    }
  }
  if (reached < 0) return null;
  const points: Point[] = [];
  for (let s = reached; s >= 0; s = from[s]!) {
    const p = s >> 2;
    points.push({ x: xs[p % W]!, y: ys[Math.floor(p / W)]! });
    const prev = from[s]!;
    if (prev >= 0) {
      const pp = prev >> 2;
      const d = (s & 3) as Dir;
      const set = used.get(segKey(pp, d)) ?? new Set<string>();
      set.add(req.source);
      used.set(segKey(pp, d), set);
    }
  }
  points.reverse();
  return simplify([req.from, ...points, req.to]);
}

/**
 * Traza cada conexión pedida rodeando los obstáculos. Las conexiones se trazan en orden; un carril
 * que ya usa otra de distinto origen cuesta más, para que no se monten. Las que salen del mismo
 * recurso sí comparten tronco. Si el margen habitual cierra un pasillo estrecho, reintenta con un
 * margen reducido antes de recurrir a `stairs`. `drawn` son rutas que ya están puestas y no se
 * mueven: sus carriles cuentan como usados.
 */
export function routeEdges(
  requests: readonly RouteRequest[],
  obstacles: readonly Obstacle[],
  drawn: readonly Route[] = [],
): Record<string, Route> {
  const routes: Record<string, Route> = {};
  if (requests.length === 0) return routes;
  const primary = buildGrid(requests, obstacles, NODE_PAD, BOX_PAD, STUB, drawn);
  let tight: RoutingGrid | null = null;

  for (const req of requests) {
    const found = solveEdge(primary, req);
    if (found) {
      routes[req.id] = found;
      continue;
    }
    // Pasillo más estrecho que el margen habitual: reintentar rodeando los obstáculos de cerca.
    tight ??= buildGrid(requests, obstacles, TIGHT_NODE_PAD, TIGHT_BOX_PAD, TIGHT_STUB, drawn);
    routes[req.id] =
      solveEdge(tight, req) ??
      stairs(req.from, req.to, req.fromSide ?? 'right', req.toSide ?? 'left');
  }
  return routes;
}
