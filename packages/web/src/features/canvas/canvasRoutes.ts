// Qué ruta lleva cada conexión del lienzo, con los recursos donde están ahora. La de ELK vale
// mientras sus dos extremos siguen donde ELK los dejó; si el usuario mueve uno, o la conexión
// salta de un dominio a otro, la traza `router.ts` rodeando recursos y cajas. Lo que el usuario ha
// ajustado a mano gana a todo y se adapta a donde estén sus recursos (`editRoute.ts`). Puro.
import type { Route } from './edgePath.js';
import { fitRoute } from './editRoute.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';
import { routeEdges, type Obstacle, type RouteRequest } from './router.js';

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
  const requests: RouteRequest[] = [];
  for (const e of edges) {
    const s = resources.get(e.source);
    const t = resources.get(e.target);
    if (!s || !t) continue;
    const from = { x: s.x + s.width, y: s.y + s.height / 2 };
    const to = { x: t.x, y: t.y + t.height / 2 };
    const own = manual[e.id];
    if (own) {
      routes[e.id] = fitRoute(own, from, to);
      continue;
    }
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
    if (elk && fresh && !crossing) routes[e.id] = elk;
    else requests.push({ id: e.id, source: e.source, target: e.target, from, to });
  }
  if (requests.length === 0) return routes;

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
  return { ...routes, ...routeEdges(requests, obstacles) };
}
