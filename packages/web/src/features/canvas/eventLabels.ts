// Los nombres de los eventos en las flechas del bus (ADR 0019): qué se ha visto pasar por cada una y
// dónde va la etiqueta, en el hueco entre las zonas y el bus. Puro.
import type { Graph } from '@pulse/shared';
import { edgeKey } from '../../store/trace.js';
import type { Point, Route } from './edgePath.js';
import { BUS_ID, inBus } from './eventMap.js';

export interface EventLabel {
  /** «VehicleReserved +1». */
  text: string;
  /** Todos los nombres. */
  names: readonly string[];
  /** El centro de la etiqueta. */
  x: number;
  y: number;
  width: number;
}

export const LABEL_HEIGHT = 18;
/** En monoespaciada de 11 px, por letra. */
const CHAR_WIDTH = 7;
const LABEL_PADDING = 16;
/** Un nombre más largo que esto invadiría la columna de al lado. */
const MAX_CHARS = 30;
/** Entre dos etiquetas. */
const LABEL_GAP = 5;
/** Lo que se queda dentro de la etiqueta su flecha, aunque se desplace. */
const HOLD = 12;
/** Alturas a las que puede ir, desde el centro del hueco. */
const LEVELS = [0, -24, 24];
const LEVEL_COST = 10;
/** Tapar la flecha de otro confunde: antes se desplaza. */
const COVER_COST = 200;
const SHIFT_STEP = 6;

const union = (lists: readonly (readonly string[] | undefined)[]) => [
  ...new Set(lists.flatMap((l) => l ?? [])),
];

/**
 * Los eventos de cada conexión. `seen` es lo que ha pasado por ella. En vivo LocalStack no dice quién
 * publica ni si un servicio propio ha leído, así que se completa con lo que se sigue del grafo: lo que sale
 * de un tópico con un único publicador conocido es suyo, y lo que entra en una cola es para quien la lee.
 */
export function eventNames(
  graph: Graph,
  seen: Readonly<Record<string, readonly string[]>>,
): Map<string, readonly string[]> {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const into = new Map<string, string[]>();
  const outOf = new Map<string, string[]>();
  for (const e of graph.edges) {
    const key = edgeKey(e.source, e.target);
    into.set(e.target, [...(into.get(e.target) ?? []), key]);
    outOf.set(e.source, [...(outOf.get(e.source) ?? []), key]);
  }
  const names = new Map<string, readonly string[]>();
  for (const e of graph.edges) {
    const key = edgeKey(e.source, e.target);
    const source = byId.get(e.source);
    const target = byId.get(e.target);
    // Lo deducido se suma a lo visto: que de una invocación se sepa el evento no borra los demás.
    let around: readonly string[] = [];
    if (source?.kind === 'queue' && !target?.dlq) {
      around = into.get(e.source) ?? [];
    } else if (
      source &&
      target &&
      !inBus(source) &&
      inBus(target) &&
      target.kind !== 'queue' &&
      into.get(e.target)!.length === 1
    ) {
      around = outOf.get(e.target) ?? [];
    }
    const own = union([...around.map((k) => seen[k]), seen[key]]);
    if (own.length > 0) names.set(key, own);
  }
  return names;
}

/** El primero y cuántos más hay. */
export function labelText(names: readonly string[]): string {
  const [first = '', ...rest] = names;
  const name = first.length > MAX_CHARS ? `${first.slice(0, MAX_CHARS - 1)}…` : first;
  return rest.length > 0 ? `${name} +${rest.length}` : name;
}

interface Band {
  top: number;
  bottom: number;
}

/** La x por la que una ruta cruza de lado a lado la altura `y`, si lo hace en vertical. */
function crossingX(route: Route, y: number): number | undefined {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1] as Point;
    const b = route[i] as Point;
    if (Math.abs(a.x - b.x) > 0.5) continue;
    const half = LABEL_HEIGHT / 2;
    if (Math.min(a.y, b.y) <= y - half && Math.max(a.y, b.y) >= y + half) return a.x;
  }
  return undefined;
}

export interface LabelledEdge {
  id: string;
  source: string;
  target: string;
  /** Las conexiones reales que lleva (`edgeKey`). */
  keys: readonly string[];
}

/**
 * Las etiquetas de las flechas que van de las zonas al bus. Con el bus plegado también las de vuelta;
 * desplegado no hacen falta: ahí se ve de qué tópico viene cada evento. Las que no caben sin montarse
 * en otra no salen.
 */
export function eventLabels(
  edges: readonly LabelledEdge[],
  routes: Readonly<Record<string, Route>>,
  names: ReadonlyMap<string, readonly string[]>,
  bus: { y: number; height: number },
  /** Lo que hay entre el bus y las zonas. */
  gap: number,
  /** Lo que se ve dentro del bus desplegado; sin nada, está plegado. */
  inside: ReadonlySet<string>,
): Record<string, EventLabel> {
  const labels: Record<string, EventLabel> = {};
  const inBusView = (id: string) => id === BUS_ID || inside.has(id);
  const wanted = edges
    .filter((e) => inBusView(e.target) !== inBusView(e.source))
    .filter((e) => e.source === BUS_ID || inBusView(e.target))
    .map((e) => ({ id: e.id, names: union(e.keys.map((k) => names.get(k))) }))
    .filter((e) => e.names.length > 0);
  const bands: Band[] = [
    { top: bus.y - gap, bottom: bus.y },
    { top: bus.y + bus.height, bottom: bus.y + bus.height + gap },
  ];
  for (const band of bands) {
    const levels = LEVELS.map((d) => (band.top + band.bottom) / 2 + d);
    const crossings = levels.map((y) =>
      Object.entries(routes).flatMap(([id, route]) => {
        const x = crossingX(route, y);
        return x === undefined ? [] : [{ id, x }];
      }),
    );
    const placed: EventLabel[] = [];
    const here = wanted
      .map((w) => ({
        ...w,
        at: crossings.map((c) => c.find((o) => o.id === w.id)?.x),
      }))
      .filter((w) => w.at.some((x) => x !== undefined))
      .sort((a, b) => Math.min(...a.at.map(orFar)) - Math.min(...b.at.map(orFar)));
    for (const w of here) {
      const text = labelText(w.names);
      const width = Math.ceil(text.length * CHAR_WIDTH + LABEL_PADDING);
      const reach = Math.max(0, width / 2 - HOLD);
      let best: (EventLabel & { cost: number }) | undefined;
      levels.forEach((y, level) => {
        const line = w.at[level];
        if (line === undefined) return;
        for (let shift = -reach; shift <= reach + 0.01; shift += SHIFT_STEP) {
          // El centro exacto siempre se prueba.
          const x = line + (Math.abs(shift) < SHIFT_STEP / 2 ? 0 : shift);
          const covered = crossings[level]!.filter(
            (o) => o.id !== w.id && Math.abs(o.x - x) < width / 2 + 2,
          ).length;
          const cost =
            covered * COVER_COST + Math.abs(x - line) + (LEVELS[level] === 0 ? 0 : LEVEL_COST);
          if (best && cost >= best.cost) continue;
          const clash = placed.some(
            (p) =>
              Math.abs(p.x - x) < (p.width + width) / 2 + LABEL_GAP &&
              Math.abs(p.y - y) < LABEL_HEIGHT + LABEL_GAP - 1,
          );
          if (!clash) best = { text, names: w.names, x, y, width, cost };
        }
      });
      if (!best) continue;
      const label: EventLabel = {
        text: best.text,
        names: best.names,
        x: best.x,
        y: best.y,
        width: best.width,
      };
      placed.push(label);
      labels[w.id] = label;
    }
  }
  return labels;
}

const orFar = (x: number | undefined) => x ?? Infinity;
