// Qué ruta lleva cada conexión del lienzo, con los recursos donde están ahora. La de ELK vale
// mientras sus dos extremos siguen donde ELK los dejó; si el usuario mueve uno, o la conexión
// salta de un dominio a otro, la traza `router.ts` rodeando recursos y cajas. Lo que el usuario ha
// ajustado a mano gana a todo y se adapta a donde estén sus recursos (`editRoute.ts`). Puro.
import type { Point, Route } from './edgePath.js';
import { fitRoute, routeSides } from './editRoute.js';
import {
  FOLDED_LABEL_GAP,
  FOLDED_LABEL_HEIGHT,
  FOLDED_LABEL_WIDTH,
  NODE_HEIGHT,
  NODE_WIDTH,
} from './nodeKinds.js';
import { sideKey, spreadPorts, type EndOffsets, type PortUse } from './edgePorts.js';
import {
  BOX_PAD,
  NODE_PAD,
  routeEdges,
  STUB,
  stub,
  type Obstacle,
  type RouteRequest,
  type Side,
} from './router.js';

/** Por qué lados sale y entra cada conexión. */
export interface EdgeSides {
  from: Side;
  to: Side;
}

/**
 * Conexiones con la ruta ya decidida, que nadie puede mover: las flechas del bus en «Por eventos»
 * (`eventLayout.ts`). Las demás se trazan teniéndolas en cuenta.
 */
export interface FixedRoutes {
  routes: Record<string, Route>;
  sides: Record<string, EdgeSides>;
  /** Cuánto se aparta cada extremo del centro de su lado. */
  ends: Record<string, EndOffsets>;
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

/** Si el tramo recto de salida/llegada por `side` choca con algún obstáculo ajeno. */
function sideBlocked(
  box: Box,
  side: Side,
  sourceId: string,
  targetId: string,
  obstacles: readonly Obstacle[],
): boolean {
  const p = stub(anchor(box, side), side);
  for (const o of obstacles) {
    if (o.id === sourceId || o.id === targetId) continue;
    if (o.contains && (o.contains.has(sourceId) || o.contains.has(targetId))) continue;
    const pad = o.contains ? BOX_PAD : NODE_PAD;
    if (
      p.x > o.x - pad + 0.5 &&
      p.x < o.x + o.width + pad - 0.5 &&
      p.y > o.y - pad + 0.5 &&
      p.y < o.y + o.height + pad - 0.5
    ) {
      return true;
    }
  }
  return false;
}

/** Ordena los cuatro lados de `from` según cuál mira mejor hacia `toward`. */
function sidesToward(from: Box, toward: Box): Side[] {
  const dx = toward.x + toward.width / 2 - (from.x + from.width / 2);
  const dy = toward.y + toward.height / 2 - (from.y + from.height / 2);
  const horiz: Side[] = dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  const vert: Side[] = dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
  return Math.abs(dy) > Math.abs(dx)
    ? [vert[0]!, horiz[0]!, horiz[1]!, vert[1]!]
    : [horiz[0]!, vert[0]!, vert[1]!, horiz[1]!];
}

/**
 * Como `pickSides`, pero evita salir o entrar por un lado tapado por otro recurso o caja pegada
 * (por ejemplo, dos colas apiladas en una misma subcaja: entra por el lateral libre en vez de por
 * arriba).
 */
function chooseSides(
  s: Box,
  t: Box,
  sourceId: string,
  targetId: string,
  obstacles: readonly Obstacle[],
): EdgeSides {
  const preferred = pickSides(s, t);
  const from = sideBlocked(s, preferred.from, sourceId, targetId, obstacles)
    ? (sidesToward(s, t).find((side) => !sideBlocked(s, side, sourceId, targetId, obstacles)) ??
      preferred.from)
    : preferred.from;
  const to = sideBlocked(t, preferred.to, sourceId, targetId, obstacles)
    ? (sidesToward(t, s).find((side) => !sideBlocked(t, side, sourceId, targetId, obstacles)) ??
      preferred.to)
    : preferred.to;
  return { from, to };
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

/**
 * Lo que tiene puntos de conexión: los recursos, las cajas plegadas (`collapse.ts`), el bus plegado y
 * lo que hay dentro del bus desplegado.
 */
const RESOURCE_TYPES: ReadonlySet<string> = new Set(['resource', 'folded', 'bus', 'busitem']);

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
  fixed?: FixedRoutes,
): FixedRoutes {
  const resources = new Map(
    nodes
      .filter((n) => RESOURCE_TYPES.has(n.type ?? ''))
      .map((n) => [
        n.id,
        {
          ...n.position,
          width: n.type === 'resource' ? NODE_WIDTH : (n.width ?? NODE_WIDTH),
          height: n.type === 'resource' ? NODE_HEIGHT : (n.height ?? NODE_HEIGHT),
        },
      ]),
  );
  const obstacles: Obstacle[] = [];
  for (const [id, p] of resources) obstacles.push({ id, ...p });
  // El nombre de una caja plegada va debajo de ella: es un obstáculo más, también para sus propias
  // conexiones, que así no salen por abajo tachándolo.
  for (const n of nodes) {
    const card = n.type === 'folded' ? resources.get(n.id) : undefined;
    if (!card) continue;
    obstacles.push({
      id: `${n.id}:label`,
      x: card.x + (card.width - FOLDED_LABEL_WIDTH) / 2,
      y: card.y + card.height + FOLDED_LABEL_GAP,
      width: FOLDED_LABEL_WIDTH,
      height: FOLDED_LABEL_HEIGHT,
    });
  }
  if (memberOf) {
    const contents = new Map<string, Set<string>>();
    for (const [resource, boxes] of memberOf) {
      for (const box of boxes) contents.set(box, (contents.get(box) ?? new Set()).add(resource));
    }
    for (const n of nodes) {
      if (
        (n.type !== 'domain' && n.type !== 'busframe') ||
        n.width === undefined ||
        n.height === undefined
      )
        continue;
      obstacles.push({
        id: n.id,
        ...n.position,
        width: n.width,
        height: n.height,
        contains: contents.get(n.id) ?? new Set(),
      });
    }
  }
  const routes: Record<string, Route> = {};
  const sides: Record<string, EdgeSides> = {};
  const fixedEnds: Record<string, EndOffsets> = {};
  const fixedPorts = new Map<string, number[]>();
  const takePort = (node: string, side: Side, offset: number) => {
    const key = sideKey(node, side);
    fixedPorts.set(key, [...(fixedPorts.get(key) ?? []), offset]);
  };
  const requests: RouteRequest[] = [];
  // Lados cuyo centro ya tiene una conexión de ELK o ajustada a mano: el reparto no lo da.
  const centerTaken = new Set<string>();
  for (const e of edges) {
    const s = resources.get(e.source);
    const t = resources.get(e.target);
    if (!s || !t) continue;
    const given = fixed?.routes[e.id];
    const givenSides = fixed?.sides[e.id];
    if (given && givenSides) {
      routes[e.id] = given;
      sides[e.id] = givenSides;
      const offsets = fixed.ends[e.id] ?? { from: 0, to: 0 };
      fixedEnds[e.id] = offsets;
      takePort(e.source, givenSides.from, offsets.from);
      takePort(e.target, givenSides.to, offsets.to);
      continue;
    }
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
    const picked = chooseSides(s, t, e.source, e.target, obstacles);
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
  if (requests.length === 0) return { routes, sides, ends: fixedEnds };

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
  const ends = spreadPorts(uses, resources, centerTaken, fixedPorts);
  for (const r of requests) {
    const offsets = ends[r.id];
    if (!offsets) continue;
    r.from = along(r.from, r.fromSide ?? 'right', offsets.from);
    r.to = along(r.to, r.toSide ?? 'left', offsets.to);
  }

  return {
    routes: {
      ...routes,
      ...routeEdges(requests, obstacles, fixed ? Object.values(fixed.routes) : []),
    },
    sides,
    ends: { ...fixedEnds, ...ends },
  };
}
