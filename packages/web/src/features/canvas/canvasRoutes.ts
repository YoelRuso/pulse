// Qué ruta lleva cada conexión del lienzo, con los recursos donde están ahora. La de ELK vale
// mientras sus dos extremos siguen donde ELK los dejó; si el usuario mueve uno, o la conexión
// salta de un dominio a otro, la traza `router.ts` rodeando recursos y cajas. Lo que el usuario ha
// ajustado a mano gana a todo y se adapta a donde estén sus recursos (`editRoute.ts`). Puro.
import type { Point, Route } from './edgePath.js';
import { fitRoute, routeSides } from './editRoute.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';
import { sideKey, spreadPorts, type EndOffsets, type PortUse } from './edgePorts.js';
import { routeEdges, STUB, type Obstacle, type RouteRequest, type Side } from './router.js';

/** Por qué lados sale y entra cada conexión. */
export interface EdgeSides {
  from: Side;
  to: Side;
}

/** Lo de siempre: sale por la derecha y entra por la izquierda. */
export const DEFAULT_SIDES: EdgeSides = { from: 'right', to: 'left' };

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Los lados más cortos entre dos recursos: por el eje en que están más separados. Si el destino
 * queda debajo más que a un lado, se sale por abajo y se entra por arriba; si queda a la derecha,
 * como siempre. Hacia atrás (a la izquierda), se sale por la izquierda y se entra por la derecha.
 * Con los dos casi pegados, lo de siempre. Puro.
 */
export function pickSides(s: Box, t: Box): EdgeSides {
  const right = t.x - (s.x + s.width);
  const left = s.x - (t.x + t.width);
  const down = t.y - (s.y + s.height);
  const up = s.y - (t.y + t.height);
  const horizontal = Math.max(right, left);
  const vertical = Math.max(down, up);
  // Sin sitio para el tramo recto de salida y el de llegada, mejor no cambiar de lado.
  const room = 2 * STUB;
  if (vertical > horizontal && vertical >= room) {
    return down >= up ? { from: 'bottom', to: 'top' } : { from: 'top', to: 'bottom' };
  }
  if (left > right && left >= room) return { from: 'left', to: 'right' };
  return DEFAULT_SIDES;
}

/** El punto del borde de `b` en el lado `side`, en su centro. */
function anchor(b: Box, side: Side) {
  switch (side) {
    case 'right':
      return { x: b.x + b.width, y: b.y + b.height / 2 };
    case 'left':
      return { x: b.x, y: b.y + b.height / 2 };
    case 'bottom':
      return { x: b.x + b.width / 2, y: b.y + b.height };
    case 'top':
      return { x: b.x + b.width / 2, y: b.y };
  }
}

/**
 * `p` movido `offset` píxeles a lo largo del lado `side`: en vertical en los lados izquierdo y
 * derecho, en horizontal arriba y abajo. Es el punto que le toca a cada conexión (`edgePorts.ts`).
 */
export function along(p: Point, side: Side, offset: number): Point {
  if (offset === 0) return p;
  return side === 'left' || side === 'right'
    ? { x: p.x, y: p.y + offset }
    : { x: p.x + offset, y: p.y };
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
}

export interface CanvasRect {
  id: string;
  type?: string | undefined;
  position: { x: number; y: number };
  width?: number | undefined;
  height?: number | undefined;
}

/** Tolerancia para dar por buena la ruta de ELK: sus puertos están justo en el borde. */
const SAME_POINT = 1;

/**
 * Rutas de todas las conexiones. `memberOf` (recurso → las cajas que lo contienen) va en las
 * formas con cajas: entonces las conexiones que cambian de caja las traza siempre el trazador, que
 * rodea las cajas de en medio. Una caja nunca estorba a lo que tiene dentro.
 */
export function canvasRoutes(
  edges: readonly CanvasEdge[],
  nodes: readonly CanvasRect[],
  elkRoutes: Readonly<Record<string, Route>>,
  memberOf: ReadonlyMap<string, readonly string[]> | null,
  manual: Readonly<Record<string, Route>> = {},
): Record<string, Route> {
  return canvasRouting(edges, nodes, elkRoutes, memberOf, manual).routes;
}

/**
 * Como `canvasRoutes`, y además por qué lado sale y entra cada conexión y cuánto se aparta cada
 * extremo del centro de su lado (`edgePorts.ts`). Las que no están en `ends` salen del centro.
 */
export function canvasRouting(
  edges: readonly CanvasEdge[],
  nodes: readonly CanvasRect[],
  elkRoutes: Readonly<Record<string, Route>>,
  memberOf: ReadonlyMap<string, readonly string[]> | null,
  manual: Readonly<Record<string, Route>> = {},
): {
  routes: Record<string, Route>;
  sides: Record<string, EdgeSides>;
  ends: Record<string, EndOffsets>;
} {
  // Los recursos y las cajas plegadas (`collapse.ts`): las dos cosas tienen puntos de conexión.
  const resources = new Map(
    nodes
      .filter((n) => n.type === 'resource' || n.type === 'folded')
      .map((n) => [
        n.id,
        {
          ...n.position,
          width: n.type === 'folded' ? (n.width ?? NODE_WIDTH) : NODE_WIDTH,
          height: n.type === 'folded' ? (n.height ?? NODE_HEIGHT) : NODE_HEIGHT,
        },
      ]),
  );
  const routes: Record<string, Route> = {};
  const sides: Record<string, EdgeSides> = {};
  const requests: RouteRequest[] = [];
  // Lados cuyo centro ya tiene una conexión de ELK o ajustada a mano: el reparto no lo da.
  const centerTaken = new Set<string>();
  for (const e of edges) {
    const s = resources.get(e.source);
    const t = resources.get(e.target);
    if (!s || !t) continue;
    const own = manual[e.id];
    if (own) {
      // Lo ajustado a mano sale y entra por donde se ajustó (`editRoute.ts`).
      const kept = routeSides(own);
      routes[e.id] = fitRoute(own, anchor(s, kept.from), anchor(t, kept.to));
      sides[e.id] = kept;
      centerTaken.add(sideKey(e.source, kept.from)).add(sideKey(e.target, kept.to));
      continue;
    }
    const from = anchor(s, 'right');
    const to = anchor(t, 'left');
    const elk = elkRoutes[e.id];
    const crossing =
      memberOf !== null && memberOf.get(e.source)?.join() !== memberOf.get(e.target)?.join();
    const first = elk?.[0];
    const last = elk?.at(-1);
    const fresh =
      first &&
      last &&
      Math.abs(first.x - from.x) <= SAME_POINT &&
      Math.abs(first.y - from.y) <= SAME_POINT &&
      Math.abs(last.x - to.x) <= SAME_POINT &&
      Math.abs(last.y - to.y) <= SAME_POINT;
    if (elk && fresh && !crossing) {
      routes[e.id] = elk;
      sides[e.id] = DEFAULT_SIDES;
      centerTaken
        .add(sideKey(e.source, DEFAULT_SIDES.from))
        .add(sideKey(e.target, DEFAULT_SIDES.to));
      continue;
    }
    const picked = pickSides(s, t);
    sides[e.id] = picked;
    requests.push({
      id: e.id,
      source: e.source,
      target: e.target,
      from: anchor(s, picked.from),
      to: anchor(t, picked.to),
      fromSide: picked.from,
      toSide: picked.to,
    });
  }
  if (requests.length === 0) return { routes, sides, ends: {} };

  // Varias conexiones por el mismo lado: cada una con su punto, ordenadas hacia su otro extremo
  // para que no se crucen al salir (`edgePorts.ts`).
  const centre = (id: string) => {
    const b = resources.get(id)!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const uses: PortUse[] = requests.flatMap((r) => [
    {
      edge: r.id,
      end: 'from' as const,
      node: r.source,
      side: r.fromSide ?? 'right',
      toward: centre(r.target),
    },
    {
      edge: r.id,
      end: 'to' as const,
      node: r.target,
      side: r.toSide ?? 'left',
      toward: centre(r.source),
    },
  ]);
  const ends = spreadPorts(uses, resources, centerTaken);
  for (const r of requests) {
    const offsets = ends[r.id];
    if (!offsets) continue;
    r.from = along(r.from, r.fromSide ?? 'right', offsets.from);
    r.to = along(r.to, r.toSide ?? 'left', offsets.to);
  }

  const obstacles: Obstacle[] = [];
  for (const [id, p] of resources) obstacles.push({ id, ...p });
  if (memberOf) {
    const contents = new Map<string, Set<string>>();
    for (const [resource, boxes] of memberOf) {
      for (const box of boxes) contents.set(box, (contents.get(box) ?? new Set()).add(resource));
    }
    for (const n of nodes) {
      if (n.type !== 'domain' || n.width === undefined || n.height === undefined) continue;
      obstacles.push({
        id: n.id,
        ...n.position,
        width: n.width,
        height: n.height,
        contains: contents.get(n.id) ?? new Set(),
      });
    }
  }
  return { routes: { ...routes, ...routeEdges(requests, obstacles) }, sides, ends };
}
