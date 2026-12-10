// Conexiones que el usuario ajusta a mano, como en draw.io: cada tramo de en medio tiene un asa, y
// al moverla el tramo se desplaza en perpendicular; los vecinos se estiran y todo sigue en ángulo
// recto. El primer y el último tramo no se mueven: son los que salen y entran en los recursos.
// Puro, sin React, para probarlo solo.
import type { Point, Route } from './edgePath.js';
import type { Side } from './router.js';

/** Asa de un tramo: dónde se pinta y hacia dónde se mueve. */
export interface SegmentHandle {
  /** Índice del tramo: va del punto `index` al `index + 1`. */
  index: number;
  /** `x` si el tramo es vertical (se mueve a los lados), `y` si es horizontal. */
  axis: 'x' | 'y';
  at: Point;
}

/**
 * La ruta con al menos un tramo que se pueda mover. Una conexión recta (dos puntos) se parte en
 * escalera por la mitad: así también se puede apartar.
 */
export function editableRoute(route: Route): Route {
  if (route.length >= 4) return route;
  const from = route[0];
  const to = route.at(-1);
  if (!from || !to) return route;
  const x = Math.round((from.x + to.x) / 2);
  return [from, { x, y: from.y }, { x, y: to.y }, to];
}

/** Un asa en medio de cada tramo que se puede mover. */
export function segmentHandles(route: Route): SegmentHandle[] {
  const handles: SegmentHandle[] = [];
  for (let index = 1; index < route.length - 2; index++) {
    const a = route[index]!;
    const b = route[index + 1]!;
    handles.push({
      index,
      axis: a.x === b.x ? 'x' : 'y',
      at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    });
  }
  return handles;
}

/** Desplaza el tramo `index` `delta` píxeles en perpendicular a él. */
export function moveSegment(route: Route, index: number, delta: number): Route {
  const a = route[index];
  const b = route[index + 1];
  if (!a || !b || index < 1 || index > route.length - 3) return route;
  const axis = a.x === b.x ? 'x' : 'y';
  return route.map((p, i) =>
    i === index || i === index + 1 ? { ...p, [axis]: Math.round(p[axis] + delta) } : p,
  );
}

/**
 * Una ruta ajustada a mano, llevada a donde están ahora sus recursos: los extremos se pegan a los
 * puntos de conexión y el primer y el último tramo siguen rectos. Lo de en medio no cambia.
 */
export function fitRoute(route: Route, from: Point, to: Point): Route {
  if (route.length < 4) return [from, to];
  const out = route.slice();
  // Un tramo vertical (sale por arriba o por abajo) sigue vertical; uno horizontal, horizontal.
  const keep = (end: Point, next: Point, at: Point): Point =>
    end.x === next.x ? { x: at.x, y: next.y } : { x: next.x, y: at.y };
  out[1] = keep(route[0]!, route[1]!, from);
  out[0] = from;
  const n = route.length;
  out[n - 2] = keep(route[n - 1]!, route[n - 2]!, to);
  out[n - 1] = to;
  return out;
}

/** Los lados por los que sale y entra una ruta, según la dirección de su primer y último tramo. */
export function routeSides(route: Route): { from: Side; to: Side } {
  const side = (end: Point | undefined, next: Point | undefined): Side => {
    if (!end || !next) return 'right';
    if (end.x === next.x && end.y !== next.y) return next.y > end.y ? 'bottom' : 'top';
    return next.x >= end.x ? 'right' : 'left';
  };
  const n = route.length;
  return { from: side(route[0], route[1]), to: side(route[n - 1], route[n - 2]) };
}
