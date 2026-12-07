// Geometría pura de las conexiones: convierte la ruta ortogonal que calcula ELK en un `path` SVG
// con las esquinas redondeadas. Sin React, para poder probarla sola.

export interface Point {
  x: number;
  y: number;
}

/** Ruta de una conexión: el punto de salida, los quiebres y el de llegada. */
export type Route = Point[];

/** Radio de las esquinas, igual que el de los nodos para que todo se lea como una pieza. */
const CORNER_RADIUS = 8;

/**
 * Distancia máxima entre el extremo que calculó ELK y el punto de conexión real. Si se supera,
 * el nodo se ha movido (por ejemplo, arrastrándolo) y la ruta ya no vale.
 */
const SNAP_TOLERANCE = 12;

/**
 * Ajusta los extremos de la ruta a los puntos de conexión de React Flow, que quedan unos píxeles
 * fuera del borde del nodo. Devuelve `null` si la ruta no corresponde a los nodos tal como están.
 */
export function snapRoute(route: Route, source: Point, target: Point): Route | null {
  const first = route[0];
  const last = route.at(-1);
  if (!first || !last || route.length < 2) return null;
  if (distance(first, source) > SNAP_TOLERANCE || distance(last, target) > SNAP_TOLERANCE) {
    return null;
  }
  return [source, ...route.slice(1, -1), target];
}

/** Radio del salto que dibuja una conexión al pasar por encima de otra. */
const JUMP_RADIUS = 5;

/** Distancia mínima entre un cruce y el final del tramo horizontal: la esquina más el salto. */
const CROSS_MARGIN = CORNER_RADIUS + JUMP_RADIUS;

interface PathOptions {
  /** Radio de las esquinas. */
  radius?: number;
  /** Cruces de esta conexión con otras: en cada uno se dibuja un salto (ver `findJumps`). */
  jumps?: readonly Point[];
}

/**
 * `path` SVG que recorre los puntos con tramos rectos y esquinas redondeadas. En los tramos
 * horizontales que cruzan otra conexión dibuja un pequeño salto, para que un cruce no se
 * confunda con una unión.
 */
export function roundedPath(
  points: Route,
  { radius = CORNER_RADIUS, jumps = [] }: PathOptions = {},
) {
  const [start, ...rest] = points;
  if (!start) return '';
  let d = `M ${start.x} ${start.y}`;
  let cursor = start;
  for (let i = 0; i < rest.length; i++) {
    const corner = rest[i] as Point;
    const prev = points[i] as Point;
    const next = rest[i + 1];
    if (!next) {
      d += jumpsAlong(cursor, corner, jumps) + ` L ${corner.x} ${corner.y}`;
      break;
    }
    // El radio no puede pasar de la mitad del tramo más corto: si no, dos esquinas se pisarían.
    const r = Math.min(radius, distance(prev, corner) / 2, distance(corner, next) / 2);
    const before = towards(corner, prev, r);
    const after = towards(corner, next, r);
    d += jumpsAlong(cursor, before, jumps);
    d += ` L ${before.x} ${before.y} Q ${corner.x} ${corner.y} ${after.x} ${after.y}`;
    cursor = after;
  }
  return d;
}

/** Saltos (semicírculos hacia arriba) del tramo horizontal de `from` a `to`. */
function jumpsAlong(from: Point, to: Point, jumps: readonly Point[]): string {
  if (Math.abs(from.y - to.y) > 0.5 || jumps.length === 0) return '';
  const dir = Math.sign(to.x - from.x);
  if (dir === 0) return '';
  // Solo los que caben enteros dentro del tramo, en el orden en que se recorre.
  const inside = jumps
    .filter(
      (j) =>
        Math.abs(j.y - from.y) < 0.5 &&
        (j.x - from.x) * dir > JUMP_RADIUS &&
        (to.x - j.x) * dir > JUMP_RADIUS,
    )
    .sort((a, b) => (a.x - b.x) * dir);
  let d = '';
  let last = from.x;
  // Hacia la derecha el arco va en sentido horario; hacia la izquierda, al revés: así siempre
  // sube por encima de la otra línea.
  const sweep = dir > 0 ? 1 : 0;
  for (const j of inside) {
    const enter = j.x - dir * JUMP_RADIUS;
    // Dos cruces muy juntos: el segundo saltaría desde dentro del primero.
    if ((enter - last) * dir < 0) continue;
    const exit = j.x + dir * JUMP_RADIUS;
    d += ` L ${enter} ${j.y} A ${JUMP_RADIUS} ${JUMP_RADIUS} 0 0 ${sweep} ${exit} ${j.y}`;
    last = exit;
  }
  return d;
}

/**
 * Puntos donde cada conexión cruza a otra, por id. Las rutas son ortogonales: un cruce es un
 * tramo horizontal que atraviesa por dentro uno vertical. Por convención salta el horizontal.
 * Tocarse en un extremo o compartir un tramo no es un cruce: es una unión de verdad (varias
 * conexiones que salen o llegan al mismo nodo), y se deja tal cual.
 */
export function findJumps(routes: Readonly<Record<string, Route>>): Record<string, Point[]> {
  const horizontal: { id: string; y: number; x1: number; x2: number }[] = [];
  const vertical: { id: string; x: number; y1: number; y2: number }[] = [];
  for (const [id, route] of Object.entries(routes)) {
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1] as Point;
      const b = route[i] as Point;
      if (Math.abs(a.y - b.y) < 0.5 && a.x !== b.x) {
        horizontal.push({ id, y: a.y, x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x) });
      } else if (Math.abs(a.x - b.x) < 0.5 && a.y !== b.y) {
        vertical.push({ id, x: a.x, y1: Math.min(a.y, b.y), y2: Math.max(a.y, b.y) });
      }
    }
  }
  const jumps: Record<string, Point[]> = {};
  for (const h of horizontal) {
    for (const v of vertical) {
      if (v.id === h.id) continue;
      // Por dentro de los dos tramos, con margen: en las esquinas no hay sitio para el salto.
      const crossesH = v.x - h.x1 > CROSS_MARGIN && h.x2 - v.x > CROSS_MARGIN;
      const crossesV = h.y - v.y1 > 0.5 && v.y2 - h.y > 0.5;
      if (crossesH && crossesV) (jumps[h.id] ??= []).push({ x: v.x, y: h.y });
    }
  }
  return jumps;
}

/** Punto a mitad del recorrido, donde se coloca la etiqueta del mensaje. */
export function routeMidpoint(points: Route): Point {
  const total = routeLength(points);
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    const segment = distance(a, b);
    if (walked + segment >= total / 2 && segment > 0) {
      return towards(a, b, total / 2 - walked);
    }
    walked += segment;
  }
  return points[0] ?? { x: 0, y: 0 };
}

function routeLength(points: Route): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distance(points[i - 1] as Point, points[i] as Point);
  }
  return total;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Punto a `length` píxeles de `from` en dirección a `to`. */
function towards(from: Point, to: Point, length: number): Point {
  const d = distance(from, to);
  if (d === 0) return from;
  return { x: from.x + ((to.x - from.x) * length) / d, y: from.y + ((to.y - from.y) * length) / d };
}
