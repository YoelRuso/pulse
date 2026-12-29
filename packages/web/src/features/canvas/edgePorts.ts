// Reparto de puntos de conexión a lo largo de cada lado de un recurso. El enrutador propio sacaba
// todas las conexiones del centro del lado, así que varias por el mismo lado se montaban. Aquí se
// da a cada extremo un desplazamiento distinto desde ese centro, ordenado según dónde está el otro
// extremo para que no se crucen al salir. Si el centro ya lo ocupa otra conexión (de ELK o
// ajustada a mano), no se da ese punto. Puro.
import type { Side } from './router.js';

/** Un extremo de una conexión que se apoya en un lado de un recurso. */
export interface PortUse {
  /** Id de la conexión. */
  edge: string;
  /** Salida o llegada. */
  end: 'from' | 'to';
  /** Recurso o tarjeta donde se apoya. */
  node: string;
  side: Side;
  /** Centro del recurso del otro extremo. */
  toward: { x: number; y: number };
}

export interface PortBox {
  width: number;
  height: number;
}

/** Desplazamiento de cada extremo desde el centro de su lado: en y para 'left'/'right', en x para 'top'/'bottom'. */
export interface EndOffsets {
  from: number;
  to: number;
}

// Separación máxima entre puntos: más allá, con pocas conexiones, quedarían demasiado sueltos.
const MAX_STEP = 16;
// Hueco libre en cada esquina, para que ningún punto quede pegado al borde redondeado.
const CORNER_MARGIN = 10;

/** Clave de un lado ocupado: `${node}:${side}`. */
export const sideKey = (node: string, side: Side) => `${node}:${side}`;

const runsVertically = (side: Side) => side === 'left' || side === 'right';

// `Math.round` puede dar -0; se normaliza para que las comparaciones y los snapshots no fallen.
const clean = (value: number) => Math.round(value) + 0;

// Lo mínimo entre un punto y el de una conexión que no se puede mover.
const MIN_APART = 10;

/**
 * Los `n` puntos más cercanos al centro que no quedan pegados a los de `taken`. Si no caben con esa
 * separación, se reparten como si no hubiera nada: mejor algo juntos que fuera del lado.
 */
function offsetsAround(n: number, length: number, taken: readonly number[]): number[] {
  const half = length / 2 - CORNER_MARGIN;
  const slots: number[] = [];
  for (let at = 0; at <= half && slots.length < n; at += MAX_STEP) {
    for (const slot of at === 0 ? [0] : [at, -at]) {
      if (slots.length < n && taken.every((t) => Math.abs(t - slot) >= MIN_APART)) slots.push(slot);
    }
  }
  return slots.length === n ? slots.sort((a, b) => a - b) : offsetsFor(n, length, false);
}

/** Los desplazamientos de `n` puntos en un lado de la longitud dada. */
function offsetsFor(n: number, length: number, centerFree: boolean): number[] {
  const half = length / 2 - CORNER_MARGIN;
  if (half <= 0) return Array.from({ length: n }, () => 0);
  if (centerFree) {
    const step = n > 1 ? Math.min(MAX_STEP, (2 * half) / (n - 1)) : 0;
    return Array.from({ length: n }, (_, i) => clean((i - (n - 1) / 2) * step));
  }
  // Con el centro ocupado, los puntos son múltiplos del paso sin el 0.
  const lower = Math.floor(n / 2);
  const upper = n - lower;
  const step = Math.min(MAX_STEP, half / Math.max(lower, upper));
  return Array.from({ length: n }, (_, i) =>
    clean(i < lower ? (i - lower) * step : (i - lower + 1) * step),
  );
}

/**
 * Reparte los puntos de cada lado. Devuelve, por conexión, el desplazamiento de su salida y de su
 * llegada; el extremo sin reparto vale 0.
 */
export function spreadPorts(
  uses: readonly PortUse[],
  boxes: ReadonlyMap<string, PortBox>,
  /** Lados cuyo centro ya ocupa otra conexión (de ELK o ajustada a mano): ese punto no se da. */
  centerTaken: ReadonlySet<string> = new Set(),
  /** Puntos de conexiones que no se mueven (las flechas del bus), por lado: se dejan libres. */
  fixed: ReadonlyMap<string, readonly number[]> = new Map(),
): Record<string, EndOffsets> {
  const result: Record<string, EndOffsets> = {};
  const groups = new Map<string, PortUse[]>();
  for (const use of uses) {
    result[use.edge] ??= { from: 0, to: 0 };
    const key = sideKey(use.node, use.side);
    const group = groups.get(key);
    if (group) group.push(use);
    else groups.set(key, [use]);
  }

  for (const [key, group] of groups) {
    const first = group[0];
    if (!first) continue;
    const box = boxes.get(first.node);
    if (!box) continue;
    const along = (use: PortUse) => (runsVertically(use.side) ? use.toward.y : use.toward.x);
    // Orden determinista: por dónde cae el otro extremo, y si empatan, por id y extremo.
    const sorted = [...group].sort(
      (a, b) =>
        along(a) - along(b) ||
        (a.edge < b.edge ? -1 : a.edge > b.edge ? 1 : 0) ||
        (a.end < b.end ? -1 : a.end > b.end ? 1 : 0),
    );
    const length = runsVertically(first.side) ? box.height : box.width;
    const taken = fixed.get(key);
    const offsets = taken
      ? offsetsAround(sorted.length, length, taken)
      : offsetsFor(sorted.length, length, !centerTaken.has(key));
    sorted.forEach((use, i) => {
      const entry = result[use.edge];
      if (entry) entry[use.end] = offsets[i] ?? 0;
    });
  }
  return result;
}
