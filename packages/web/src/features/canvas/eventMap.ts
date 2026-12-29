// Reparto de la vista «Por eventos» (ADR 0019): los tópicos, los buses, los flujos y las colas van
// a un bus común en medio del lienzo; lo demás, a una zona por responsabilidad (su dominio), encima
// o debajo del bus. Así cada recurso tiene una sola flecha hacia el bus y otra desde él, en vez de
// un cable por cada pareja que se habla. Puro: recibe el grafo y no sabe de posiciones.
import type { Graph, GraphNode } from '@pulse/shared';
import { NO_DOMAIN } from './serviceGroups.js';

/** Id del bus en el lienzo. */
export const BUS_ID = 'bus:events';

export interface EventZone {
  id: string;
  label: string;
  members: string[];
}

export interface EventMap {
  /** Lo que va dentro del bus. */
  bus: string[];
  /** Quién publica en el bus y quién escucha de él. Los demás recursos no lo tocan. */
  touches: Map<string, { publishes: boolean; listens: boolean }>;
  zones: EventZone[];
  /**
   * Aplicaciones sin dominio que solo llaman a servicios (la de los usuarios): van sueltas, por
   * fuera de las zonas a las que llaman.
   */
  loose: string[];
  /** Llamadas directas: las conexiones que no pasan por el bus. */
  direct: Link[];
}

export interface Link {
  source: string;
  target: string;
}

/** Si un recurso va dentro del bus: por donde pasan los eventos y donde esperan. */
export function inBus(n: GraphNode): boolean {
  return n.kind === 'topic' || n.kind === 'eventbus' || n.kind === 'stream' || n.kind === 'queue';
}

export const zoneIdOf = (n: GraphNode) => `zone:${n.group?.trim() || NO_DOMAIN}`;

export function eventMap(graph: Graph): EventMap {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const bus = new Set(graph.nodes.filter(inBus).map((n) => n.id));
  const touches: EventMap['touches'] = new Map();
  const direct: Link[] = [];
  for (const { source, target } of graph.edges) {
    if (source === target || !byId.has(source) || !byId.has(target)) continue;
    const from = bus.has(source);
    const to = bus.has(target);
    if (from && to) continue;
    if (!from && !to) {
      direct.push({ source, target });
      continue;
    }
    const id = from ? target : source;
    const touch = touches.get(id) ?? { publishes: false, listens: false };
    if (from) touch.listens = true;
    else touch.publishes = true;
    touches.set(id, touch);
  }

  // Suelta solo si llama a algo con zona: si no, no habría dónde ponerla.
  const isLoose = (n: GraphNode) => n.kind === 'app' && !n.group?.trim() && !touches.has(n.id);
  const loose = graph.nodes
    .filter(
      (n) =>
        isLoose(n) &&
        direct.some((l) => {
          const other = l.source === n.id ? l.target : l.target === n.id ? l.source : undefined;
          return other !== undefined && !isLoose(byId.get(other)!);
        }),
    )
    .map((n) => n.id);

  const zones = new Map<string, EventZone>();
  for (const n of graph.nodes) {
    if (bus.has(n.id) || loose.includes(n.id)) continue;
    const id = zoneIdOf(n);
    const zone = zones.get(id) ?? { id, label: n.group?.trim() || NO_DOMAIN, members: [] };
    zone.members.push(n.id);
    zones.set(id, zone);
  }
  return { bus: [...bus], touches, zones: [...zones.values()], loose, direct };
}

/** La caja de cada recurso en esta vista: el bus o su zona. Las aplicaciones sueltas, ninguna. */
export function eventMembership(graph: Graph): Map<string, string[]> {
  const { bus, zones } = eventMap(graph);
  return new Map([
    ...bus.map((id): [string, string[]] => [id, [BUS_ID]]),
    ...zones.flatMap((z) => z.members.map((id): [string, string[]] => [id, [z.id]])),
  ]);
}

/** Con quién se habla cada uno, en los dos sentidos. */
function neighboursOf(links: readonly Link[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (a: string, b: string) => out.set(a, (out.get(a) ?? new Set()).add(b));
  for (const { source, target } of links) {
    if (source === target) continue;
    add(source, target);
    add(target, source);
  }
  return out;
}

/**
 * Ordena de izquierda a derecha para que los que se llaman queden seguidos y, si se puede, quien
 * llama antes que el llamado. Sin llamadas, el orden en que llegan.
 */
export function orderByLinks(ids: readonly string[], links: readonly Link[]): string[] {
  const left = new Set(ids);
  const own = links.filter((l) => left.has(l.source) && left.has(l.target));
  const neighbours = neighboursOf(own);
  /** Quién llama a cada uno y aún no está colocado. */
  const callers = new Map<string, Set<string>>();
  for (const { source, target } of own) {
    if (source !== target) callers.set(target, (callers.get(target) ?? new Set()).add(source));
  }
  const placed: string[] = [];
  const nearPlaced = new Set<string>();
  while (left.size > 0) {
    const nextToLast = neighbours.get(placed.at(-1) ?? '');
    let next = '';
    let bestScore = -1;
    // El primero entre los mejores: el resultado no depende más que del grafo.
    for (const id of left) {
      const score =
        (nextToLast?.has(id) ? 4 : 0) +
        (nearPlaced.has(id) ? 2 : 0) +
        ((callers.get(id)?.size ?? 0) > 0 ? 0 : 1);
      if (score > bestScore) {
        next = id;
        bestScore = score;
      }
    }
    placed.push(next);
    left.delete(next);
    for (const id of neighbours.get(next) ?? []) {
      nearPlaced.add(id);
      callers.get(id)?.delete(next);
    }
  }
  return placed;
}

/** Filas de una zona, contando la que toca el bus: más allá crece a lo ancho. */
export const MAX_ROWS = 3;

export interface ZoneGrid {
  /** Columna y fila de cada recurso; la fila 0 es la más cercana al bus. */
  cells: Map<string, { column: number; row: number }>;
  columns: number;
  rows: number;
}

/**
 * Reparte una zona en una rejilla. Quien toca el bus va en la primera fila y tiene su columna: su
 * flecha sale recta. Los demás se ponen detrás, junto a quien llaman o les llama, para no ensanchar
 * el mapa. Detrás de uno al que llaman desde fuera de la zona (`calledFromOutside`) no se pone nada:
 * por ahí le llega la llamada.
 */
export function zoneGrid(
  members: readonly string[],
  touches: ReadonlyMap<string, unknown>,
  links: readonly Link[],
  calledFromOutside: ReadonlySet<string> = new Set(),
): ZoneGrid {
  const cells: ZoneGrid['cells'] = new Map();
  const taken = new Set<string>();
  let columns = 0;
  const put = (id: string, column: number, row: number) => {
    cells.set(id, { column, row });
    taken.add(`${column},${row}`);
    columns = Math.max(columns, column + 1);
    if (!calledFromOutside.has(id)) return;
    for (let behind = row + 1; behind < MAX_ROWS; behind++) taken.add(`${column},${behind}`);
  };
  const free = (column: number, row: number) =>
    column >= 0 && row >= 0 && row < MAX_ROWS && !taken.has(`${column},${row}`);

  const inside = new Set(members);
  const own = links.filter((l) => inside.has(l.source) && inside.has(l.target));
  const front = members.filter((id) => touches.has(id));
  orderByLinks(front, own).forEach((id, i) => put(id, i, 0));

  // Un `Set` guarda el orden y borra sin recorrerlo: una zona puede tener cientos de recursos.
  const rest = new Set(
    orderByLinks(
      members.filter((id) => !touches.has(id)),
      own,
    ),
  );
  const neighbours = neighboursOf(own);
  while (rest.size > 0) {
    // Primero los que tienen a alguien ya colocado; el último colocado manda, y una cadena sigue.
    let pair: { near: string; id: string } | undefined;
    for (const near of [...cells.keys()].reverse()) {
      const id = [...(neighbours.get(near) ?? [])].find((n) => rest.has(n));
      if (id === undefined) continue;
      pair = { near, id };
      break;
    }
    const [first] = rest;
    const id = pair?.id ?? first!;
    rest.delete(id);

    const at = pair && cells.get(pair.near);
    const beside = at
      ? [
          { column: at.column, row: at.row + 1 },
          { column: at.column, row: at.row - 1 },
          { column: at.column + 1, row: at.row },
          { column: at.column - 1, row: at.row },
        ].find((c) => free(c.column, c.row))
      : undefined;
    const cell = beside ?? nearestFree(at ?? { column: 0, row: 0 }, columns, free);
    put(id, cell.column, cell.row);
  }
  const rows = Math.max(0, ...[...cells.values()].map((c) => c.row + 1));
  return { cells, columns, rows };
}

/** El hueco más cercano a `from`. Abrir una columna nueva cuesta más que usar una que ya está. */
function nearestFree(
  from: { column: number; row: number },
  columns: number,
  free: (column: number, row: number) => boolean,
): { column: number; row: number } {
  let best = { column: columns, row: 0 };
  let bestCost = Infinity;
  for (let column = 0; column <= columns; column++) {
    for (let row = 0; row < MAX_ROWS; row++) {
      if (!free(column, row)) continue;
      const cost =
        Math.abs(column - from.column) +
        Math.abs(row - from.row) +
        (column === columns ? MAX_ROWS : 0);
      if (cost < bestCost) {
        best = { column, row };
        bestCost = cost;
      }
    }
  }
  return best;
}

/** Lo que cuesta, en columnas de desequilibrio, que una llamada directa tenga que cruzar el bus. */
const CROSSING_COST = 4;
/** Hasta cuántas zonas se prueban todos los repartos (2^11); con más, se mejora una a una. */
const EXHAUSTIVE_ZONES = 12;

/**
 * Qué zonas van encima del bus y cuáles debajo: las que se llaman, en el mismo lado, y los dos
 * lados con un ancho parecido. La primera zona siempre va encima.
 */
export function splitSides(
  zones: readonly { id: string; columns: number }[],
  links: readonly (Link & { weight?: number })[],
): { top: string[]; bottom: string[] } {
  const index = new Map(zones.map((z, i) => [z.id, i]));
  const pairs = links
    .map((l) => [index.get(l.source), index.get(l.target), l.weight ?? 1] as const)
    .filter(
      (p): p is readonly [number, number, number] => p[0] !== undefined && p[1] !== undefined,
    );
  const cost = (below: readonly boolean[]) => {
    const crossings = pairs.reduce((n, [a, b, w]) => n + (below[a] !== below[b] ? w : 0), 0);
    const balance = zones.reduce((sum, z, i) => sum + (below[i] ? -z.columns : z.columns), 0);
    return crossings * CROSSING_COST + Math.abs(balance);
  };

  let best = zones.map(() => false);
  if (zones.length <= EXHAUSTIVE_ZONES) {
    for (let mask = 1; mask < 2 ** Math.max(0, zones.length - 1); mask++) {
      const candidate = zones.map((_, i) => i > 0 && ((mask >> (i - 1)) & 1) === 1);
      if (cost(candidate) < cost(best)) best = candidate;
    }
  } else {
    for (let improved = true; improved;) {
      improved = false;
      for (let i = 1; i < zones.length; i++) {
        const candidate = best.map((b, j) => (j === i ? !b : b));
        if (cost(candidate) < cost(best)) {
          best = candidate;
          improved = true;
        }
      }
    }
  }
  const side = (below: boolean) =>
    orderZones(
      zones.filter((_, i) => best[i] === below),
      links,
    );
  return { top: side(false), bottom: side(true) };
}

/** Hasta cuántas zonas por lado se prueban todos los órdenes (7! = 5040). */
const PERMUTED_ZONES = 7;

/** El orden de las zonas de un lado con las llamadas más cortas; si empatan, el de llegada. */
function orderZones(
  zones: readonly { id: string; columns: number }[],
  links: readonly Link[],
): string[] {
  const ids = zones.map((z) => z.id);
  const own = links.filter((l) => ids.includes(l.source) && ids.includes(l.target));
  if (own.length === 0) return ids;
  if (zones.length > PERMUTED_ZONES) return orderByLinks(ids, own);
  let best = ids;
  let bestLength = Infinity;
  const visit = (order: readonly { id: string; columns: number }[], left: typeof zones) => {
    if (left.length > 0) {
      left.forEach((z, i) => visit([...order, z], [...left.slice(0, i), ...left.slice(i + 1)]));
      return;
    }
    const centre = new Map<string, number>();
    let x = 0;
    for (const z of order) {
      centre.set(z.id, x + z.columns / 2);
      x += z.columns;
    }
    const length = own.reduce(
      (sum, l) => sum + Math.abs(centre.get(l.source)! - centre.get(l.target)!),
      0,
    );
    if (length < bestLength) {
      bestLength = length;
      best = order.map((z) => z.id);
    }
  };
  visit([], zones);
  return best;
}
