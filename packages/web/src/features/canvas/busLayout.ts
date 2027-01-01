// El bus de «Por eventos» desplegado (ADR 0019), como un plano de metro: cada tópico es una línea
// horizontal de su color y cada conexión, un punto en ella. Las colas van en el borde del bus, en la
// columna de quien las lee, con su DLQ pegada; así lo que sale de ellas baja o sube recto. Puro.
import type { Graph, GraphNode } from '@pulse/shared';
import type { FixedRoutes } from './canvasRoutes.js';
import type { Point, Route } from './edgePath.js';
import { edgeDimmed } from '../../store/flow.js';
import { edgeKey } from '../../store/trace.js';
import { inBus } from './eventMap.js';
import { NODE_WIDTH } from './nodeKinds.js';
import type { Side } from './router.js';

/**
 * Lo que el bus abierto sobresale por la izquierda: los nombres de los tópicos y un pasillo para las
 * flechas de una línea a otra. Con más de `GUTTER_LINKS`, el pasillo crece.
 */
const BUS_GUTTER = 256;
const GUTTER_LINKS = 3;
export const TOPIC_WIDTH = 196;
export const ITEM_HEIGHT = 36;
export const QUEUE_WIDTH = 184;
export const DLQ_WIDTH = 126;
export const DLQ_HEIGHT = 30;
const PADDING = 20;
/** Sitio para el nombre del bus y su botón, si arriba no hay colas. */
const TITLE_HEIGHT = 40;
/** Entre las colas y la primera línea, y entre una línea y la siguiente. */
const LANES_MARGIN = 44;
const LANE_PITCH = 50;
const STACK_GAP = 16;
const DLQ_GAP = 12;
/** Colas sin lector que se apilan en una misma columna. */
const MAX_ORPHANS = 3;
/** Lo que se queda corta la flecha que llega a una línea, para no tapar su punto. */
const TAP_GAP = 7;
/** Entre dos tramos verticales que coinciden en altura. Si no caben, se van juntando. */
const APART = 9;
const TIGHTER = [APART, 6, 4, 3, 2, 1];
/** Entre las líneas que bajan juntas a varias colas apiladas: han de distinguirse y poder seguirse. */
const FEED_PITCH = 14;
/** Entre las que salen de esas colas hacia quien las lee. */
const READ_PITCH = 10;
/** Del costado de una cola a la línea más cercana, a la izquierda y a la derecha. */
const FEED_GAP = 10;
const READ_GAP = 8;
/** Entre la última línea de una columna y la primera de la siguiente. */
const COLUMN_MARGIN = 14;
/**
 * Con más líneas que estas hacia las colas de detrás, las flechas del dueño no caben entre ellas y su
 * recurso: las rodean por fuera, para no cortarlas.
 */
const MAX_BESIDE = 2;

/**
 * Colores de los tópicos. Lejos de los que ya significan algo en el lienzo: azul en marcha, verde
 * hecho, rojo fallo, ámbar cola, gris llamada directa. Si hay más tópicos se repiten: la línea sigue llevando a su nombre.
 */
export const TOPIC_COLORS = [
  '#c9a2ff',
  '#6fd0e6',
  '#f59ac4',
  '#b9d36c',
  '#d9c7a3',
  '#8f9bff',
  '#eef07a',
  '#e05fe0',
  '#2fb3a8',
  '#b98560',
  '#9a5cff',
];
export const QUEUE_COLOR = '#e3b341';
export const DLQ_COLOR = '#f47067';

export interface BusItem {
  role: 'topic' | 'queue' | 'dlq';
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  /** Una DLQ, esté pegada a su cola o suelta: si tiene mensajes, avisa. */
  dlq: boolean;
  /** Cola que no lee nadie conocido. */
  orphan: boolean;
}

export interface BusLane {
  id: string;
  color: string;
  y: number;
  x1: number;
  x2: number;
  /** Dónde se conecta algo, y las conexiones que lo hacen ahí (`edgeKey`). */
  taps: { x: number; keys: string[] }[];
}

export interface OpenBus {
  x: number;
  width: number;
  height: number;
  items: Record<string, BusItem>;
  lanes: BusLane[];
  fixed: FixedRoutes;
  /** Color de cada conexión que toca el bus: el de su tópico, o el de la cola. */
  tints: Record<string, string>;
}

/** Hasta dónde se enciende la línea de un tópico: su última conexión sin atenuar. */
export function litReach(state: Parameters<typeof edgeDimmed>[0], lane: BusLane): number {
  return Math.max(
    lane.x1,
    ...lane.taps.filter((t) => t.keys.some((key) => !edgeDimmed(state, key))).map((t) => t.x),
  );
}

/** Un recurso que toca el bus: dónde empieza su columna y a qué lado está. */
export interface BusNeighbour {
  x: number;
  above: boolean;
  /** Lo que su columna se ensancha a cada lado. */
  room?: ColumnRoom;
}

/** Sitio de más, a cada lado de un recurso, para las líneas de las colas que lee. */
export interface ColumnRoom {
  left: number;
  right: number;
}

/** De arriba abajo, las líneas: primero las que usan sobre todo los de arriba. Menos cruces. */
function orderLanes(
  graph: Graph,
  lanes: readonly GraphNode[],
  sideOf: (id: string) => number,
): GraphNode[] {
  const score = new Map(
    lanes.map((lane) => {
      const sides = graph.edges
        .filter((e) => e.source === lane.id || e.target === lane.id)
        .map((e) => sideOf(e.source === lane.id ? e.target : e.source))
        .filter((s) => s !== 0);
      return [lane.id, sides.reduce((a, b) => a + b, 0) / Math.max(1, sides.length)];
    }),
  );
  return [...lanes].sort((a, b) => score.get(a.id)! - score.get(b.id)!);
}

/** Tramos verticales ya puestos: dos que coinciden en altura no pueden ir pegados. */
class Verticals {
  private readonly lines: { x: number; y1: number; y2: number }[] = [];

  /**
   * La x libre más cercana a `wanted` dentro de `[min, max]`. Si no cabe con la separación normal, con
   * la mayor que quepa.
   */
  take(wanted: number, [min, max]: readonly [number, number], ya: number, yb: number): number {
    const y1 = Math.min(ya, yb);
    const y2 = Math.max(ya, yb);
    const beside = this.lines.filter((l) => l.y2 > y1 && l.y1 < y2);
    const start = Math.round(Math.min(max, Math.max(min, wanted)));
    const nearest = (gap: number) => {
      for (let step = 0; step <= max - min; step++) {
        for (const x of [start + step, start - step]) {
          if (x >= min && x <= max && beside.every((l) => Math.abs(l.x - x) >= gap)) return x;
        }
      }
      return undefined;
    };
    let found: number | undefined;
    for (const gap of TIGHTER) if ((found ??= nearest(gap)) !== undefined) break;
    found ??= start;
    this.lines.push({ x: found, y1, y2 });
    return found;
  }
}

/** Una columna de colas en un borde del bus. */
interface Stack {
  /** Quien las lee; sin él, son colas sin lector. */
  owner: string | undefined;
  /** Quien envía directamente a la primera, si está en su columna: la flecha va recta. */
  sender?: string | undefined;
  above: boolean;
  /** Dónde empieza la columna y dónde empiezan sus colas. */
  columnX: number;
  x: number;
  queues: string[];
}

/** Cada DLQ, con la primera cola de la que sale que no tenga ya otra: cola → DLQ. */
function attachedDlqs(graph: Graph): Map<string, string> {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const dlqOf = new Map<string, string>();
  const attached = new Set<string>();
  for (const e of graph.edges) {
    const source = byId.get(e.source);
    const target = byId.get(e.target);
    if (e.source === e.target || source?.kind !== 'queue' || source.dlq || !target?.dlq) continue;
    if (dlqOf.has(e.source) || attached.has(e.target)) continue;
    dlqOf.set(e.source, e.target);
    attached.add(e.target);
  }
  return dlqOf;
}

/** Cuánto se apartan las colas del principio de la columna de quien las lee. */
const stackInset = (onLanes: boolean, queues: number) =>
  // Si además publica, o escucha sin cola, esa flecha pasa por la izquierda de sus colas.
  onLanes ? (queues > 1 ? 52 : 34) : (NODE_WIDTH - QUEUE_WIDTH) / 2;

/**
 * Lo que hay que ensanchar la columna de quien lee varias colas para que sus líneas no se junten. No
 * depende de si el bus está desplegado: así al desplegarlo nada cambia de columna.
 */
export function columnRooms(
  graph: Graph,
  touches: { has(id: string): boolean },
  columnPitch: number,
): Map<string, ColumnRoom> {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const isLane = (id: string) => {
    const n = byId.get(id);
    return n !== undefined && inBus(n) && n.kind !== 'queue';
  };
  const edges = graph.edges.filter((e) => e.source !== e.target);
  const attached = new Set(attachedDlqs(graph).values());
  const queuesOf = new Map<string, string[]>();
  for (const n of graph.nodes) {
    if (n.kind !== 'queue' || attached.has(n.id)) continue;
    const owner = edges.find((e) => e.source === n.id && touches.has(e.target))?.target;
    if (owner !== undefined) queuesOf.set(owner, [...(queuesOf.get(owner) ?? []), n.id]);
  }
  const rooms = new Map<string, ColumnRoom>();
  for (const [owner, queues] of queuesOf) {
    if (queues.length < 2) continue;
    // La última recibe de frente; las demás, por el pasillo, donde también van las flechas del dueño.
    const behind = new Set(queues.slice(0, -1));
    const feeds = edges.filter((e) => isLane(e.source) && behind.has(e.target)).length;
    const own = edges.filter(
      (e) => (e.source === owner && isLane(e.target)) || (e.target === owner && isLane(e.source)),
    ).length;
    const inset = stackInset(own > 0, queues.length);
    const beside = own > 0 && feeds <= MAX_BESIDE;
    const left = beside ? 0 : FEED_GAP + (feeds + own - 1) * FEED_PITCH - inset;
    const aisle = inset + QUEUE_WIDTH + READ_GAP + (behind.size - 1) * READ_PITCH;
    const right = aisle + COLUMN_MARGIN - columnPitch;
    if (left > 0 || right > 0) {
      rooms.set(owner, { left: Math.max(0, left), right: Math.max(0, right) });
    }
  }
  return rooms;
}

export function openBus(
  graph: Graph,
  neighbours: ReadonlyMap<string, BusNeighbour>,
  /** Columnas que no usa nadie que toque el bus: ahí caben las colas sin lector. */
  freeColumns: readonly BusNeighbour[],
  /** Hasta dónde llega el mapa por la derecha. */
  contentWidth: number,
  columnPitch: number,
  /** Del borde del bus al recurso que lo toca, a cada lado. */
  reach: { above: number; below: number },
): OpenBus {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const inside = new Map(graph.nodes.filter(inBus).map((n) => [n.id, n]));
  const edges = graph.edges.filter(
    (e) =>
      e.source !== e.target &&
      byId.has(e.source) &&
      byId.has(e.target) &&
      (inside.has(e.source) || inside.has(e.target)),
  );
  const isQueue = (id: string) => inside.get(id)?.kind === 'queue';

  const dlqOf = attachedDlqs(graph);
  const attached = new Set(dlqOf.values());

  // Las colas, en la columna de quien las lee.
  // Quien tiene flechas con las líneas: necesita sitio junto a sus colas para que pasen.
  const isLane = (id: string) => inside.has(id) && !isQueue(id);
  const onLanes = new Set([
    ...edges.filter((e) => isLane(e.target)).map((e) => e.source),
    ...edges.filter((e) => isLane(e.source)).map((e) => e.target),
  ]);
  const stacks = new Map<string, Stack>();
  const senders = new Map<string, Stack>();
  const orphans: string[] = [];
  for (const n of inside.values()) {
    if (n.kind !== 'queue' || attached.has(n.id)) continue;
    const owner = edges.find((e) => e.source === n.id && neighbours.has(e.target))?.target;
    if (owner === undefined) {
      // La de una programación o un bucket, en la columna de quien le envía si no hay nada más ahí.
      const sender = edges.find(
        (e) =>
          e.target === n.id &&
          neighbours.has(e.source) &&
          !onLanes.has(e.source) &&
          !senders.has(e.source) &&
          !edges.some((o) => o.target === e.source),
      )?.source;
      if (sender === undefined) {
        orphans.push(n.id);
        continue;
      }
      const { x, above } = neighbours.get(sender)!;
      senders.set(sender, { owner: undefined, sender, above, columnX: x, x, queues: [n.id] });
      continue;
    }
    const { x, above } = neighbours.get(owner)!;
    const stack = stacks.get(owner) ?? { owner, above, columnX: x, x, queues: [] };
    stack.queues.push(n.id);
    stacks.set(owner, stack);
  }
  for (const s of [...stacks.values(), ...senders.values()]) {
    s.x = s.columnX + stackInset(onLanes.has(s.owner ?? ''), s.queues.length);
  }
  const orphanStacks = placeOrphans(orphans, freeColumns, contentWidth, columnPitch, (queue) =>
    edges
      .filter((e) => e.target === queue)
      .flatMap((e) =>
        neighbours.has(e.source)
          ? [neighbours.get(e.source)!.x]
          : edges
              .filter((p) => p.target === e.source && neighbours.has(p.source))
              .map((p) => neighbours.get(p.source)!.x),
      ),
  );
  const allStacks = [...stacks.values(), ...senders.values(), ...orphanStacks];

  // Alturas: colas de arriba, líneas, colas de abajo.
  const blockHeight = (queue: string) =>
    ITEM_HEIGHT + (dlqOf.has(queue) ? DLQ_GAP + DLQ_HEIGHT : 0);
  const stackHeight = (s: Stack) =>
    s.queues.reduce((sum, q) => sum + blockHeight(q) + STACK_GAP, -STACK_GAP);
  const depth = (above: boolean) =>
    Math.max(0, ...allStacks.filter((s) => s.above === above).map(stackHeight));
  const topDepth = Math.max(TITLE_HEIGHT, depth(true));
  const bottomDepth = depth(false);
  const stackOf = new Map(allStacks.flatMap((s) => s.queues.map((q) => [q, s] as const)));
  const sideOf = (id: string) => {
    const above = neighbours.get(id)?.above ?? stackOf.get(id)?.above;
    return above === undefined ? 0 : above ? -1 : 1;
  };
  const topics = orderLanes(
    graph,
    [...inside.values()].filter((n) => n.kind !== 'queue'),
    sideOf,
  );
  const firstLane = PADDING + topDepth + LANES_MARGIN;
  const lastLane = firstLane + Math.max(0, topics.length - 1) * LANE_PITCH;
  const height = lastLane + LANES_MARGIN + (bottomDepth > 0 ? bottomDepth + PADDING : 0);

  const items: Record<string, BusItem> = {};
  const links = edges.filter((e) => isLane(e.source) && isLane(e.target)).length;
  const gutter = BUS_GUTTER + Math.max(0, links - GUTTER_LINKS) * APART;
  const headX = PADDING - gutter;
  const lanes = new Map<string, BusLane>();
  topics.forEach((t, i) => {
    const y = firstLane + i * LANE_PITCH;
    const color = TOPIC_COLORS[i % TOPIC_COLORS.length]!;
    const x1 = headX + TOPIC_WIDTH;
    lanes.set(t.id, { id: t.id, color, y, x1, x2: x1, taps: [] });
    items[t.id] = {
      role: 'topic',
      x: headX,
      y: y - ITEM_HEIGHT / 2,
      width: TOPIC_WIDTH,
      height: ITEM_HEIGHT,
      color,
      dlq: false,
      orphan: false,
    };
  });
  for (const s of allStacks) {
    // Del borde del bus hacia las líneas; la DLQ, del lado de las líneas.
    let away = PADDING;
    for (const queue of s.queues) {
      const at = (from: number, size: number) => (s.above ? from : height - from - size);
      const isDlq = byId.get(queue)!.dlq === true;
      items[queue] = {
        role: 'queue',
        x: s.x,
        y: at(away, ITEM_HEIGHT),
        width: QUEUE_WIDTH,
        height: ITEM_HEIGHT,
        color: isDlq ? DLQ_COLOR : QUEUE_COLOR,
        dlq: isDlq,
        // Que nadie lea una DLQ es lo normal.
        orphan: s.owner === undefined && !isDlq,
      };
      const dlq = dlqOf.get(queue);
      if (dlq !== undefined) {
        items[dlq] = {
          role: 'dlq',
          x: s.x + QUEUE_WIDTH - DLQ_WIDTH,
          y: at(away + ITEM_HEIGHT + DLQ_GAP, DLQ_HEIGHT),
          width: DLQ_WIDTH,
          height: DLQ_HEIGHT,
          color: DLQ_COLOR,
          dlq: true,
          orphan: false,
        };
      }
      away += blockHeight(queue) + STACK_GAP;
    }
  }

  // Las flechas.
  const fixed: FixedRoutes = { routes: {}, sides: {}, ends: {} };
  const tints: Record<string, string> = {};
  const put = (
    id: string,
    route: Route,
    from: Side,
    to: Side,
    ends: { from?: number; to?: number } = {},
  ) => {
    fixed.routes[id] = route;
    fixed.sides[id] = { from, to };
    fixed.ends[id] = { from: ends.from ?? 0, to: ends.to ?? 0 };
  };
  const verticals = new Verticals();
  const tap = (lane: BusLane, x: number, e: { source: string; target: string }) => {
    const key = edgeKey(e.source, e.target);
    // Uno de arriba y otro de abajo pueden conectarse en el mismo punto.
    const same = lane.taps.find((t) => t.x === x);
    if (same) same.keys.push(key);
    else lane.taps.push({ x, keys: [key] });
    lane.x2 = Math.max(lane.x2, x);
  };
  /** El borde, mirando al bus, de un recurso de fuera. */
  const edgeOf = (n: BusNeighbour) => (n.above ? -reach.above : height + reach.below);
  /** Reparte `count` líneas alrededor de un centro. */
  const spread = (i: number, count: number, step: number) => (i - (count - 1) / 2) * step;

  for (const e of edges) {
    const source = inside.get(e.source);
    const target = inside.get(e.target);
    tints[e.id] =
      target?.dlq || source?.dlq
        ? DLQ_COLOR
        : (lanes.get(e.source)?.color ?? lanes.get(e.target)?.color ?? QUEUE_COLOR);
  }

  /** Por dónde pasan las flechas de un recurso con las líneas: por su centro o junto a sus colas. */
  const passage = (id: string, n: BusNeighbour) => {
    const stack = stacks.get(id);
    if (!stack) {
      const range = [n.x + 14, n.x + NODE_WIDTH - 14] as const;
      return { range, centre: n.x + NODE_WIDTH / 2, step: 18 };
    }
    const range = [n.x + 8, stack.x - 8] as const;
    return { range, centre: stack.queues.length > 1 ? n.x + 12 : n.x + 17, step: APART };
  };

  /** Las líneas que van a las colas de detrás de una columna. */
  const feedsOf = (s: Stack) => {
    const behind = new Set(s.queues.slice(0, -1));
    return edges.filter((e) => behind.has(e.target) && lanes.has(e.source)).length;
  };
  /**
   * La flecha de un recurso con una línea, del recurso a ella. Recta; pero si entre medias bajan muchas
   * líneas a sus colas, sale del recurso, las rodea por fuera del bus y entra por la izquierda de todas.
   */
  const around = new Map<string, number>();
  const ownRoute = (id: string, n: BusNeighbour, wanted: number, laneY: number): Point[] => {
    const { range } = passage(id, n);
    const y = edgeOf(n);
    const stack = stacks.get(id);
    const feeds = stack ? feedsOf(stack) : 0;
    if (!stack || feeds <= MAX_BESIDE) {
      const x = verticals.take(wanted, range, y, laneY);
      return [
        { x, y },
        { x, y: laneY },
      ];
    }
    const own = edges.filter(
      (e) => (e.source === id && lanes.has(e.target)) || (e.target === id && lanes.has(e.source)),
    ).length;
    const i = around.get(id) ?? 0;
    around.set(id, i + 1);
    // La que sale más a la derecha gira más cerca del bus: así tampoco se cortan entre ellas.
    const step = Math.min(READ_PITCH, (reach[n.above ? 'above' : 'below'] - 32) / own);
    const away = 16 + step * (own - 1 - i);
    const turn = n.above ? -away : height + away;
    const exit = verticals.take(n.x + 12 + i * APART, range, y, turn);
    const outermost = stack.x - FEED_GAP - (feeds - 1) * FEED_PITCH;
    const last = outermost - own * FEED_PITCH;
    const x = verticals.take(
      outermost - (own - i) * FEED_PITCH,
      [last, outermost - FEED_PITCH],
      turn,
      laneY,
    );
    return [
      { x: exit, y },
      { x: exit, y: turn },
      { x, y: turn },
      { x, y: laneY },
    ];
  };

  // Publicar: del recurso a la línea.
  for (const [id, n] of neighbours) {
    const own = edges
      .filter((e) => e.source === id && lanes.has(e.target))
      .sort((a, b) => lanes.get(a.target)!.y - lanes.get(b.target)!.y);
    const { centre, step } = passage(id, n);
    own.forEach((e, i) => {
      const lane = lanes.get(e.target)!;
      const side: Side = n.above ? 'bottom' : 'top';
      const end = lane.y + (n.above ? -TAP_GAP : TAP_GAP);
      const route = ownRoute(id, n, centre + spread(i, own.length, step), end);
      put(e.id, route, side, 'right', { from: route[0]!.x - n.x - NODE_WIDTH / 2 });
      tap(lane, route.at(-1)!.x, e);
    });
  }

  // De la línea a la cola.
  for (const s of allStacks) {
    const feeds = feedsOf(s);
    // La cola más lejana de las líneas, por fuera: así ninguna corta a las demás al girar hacia su cola.
    let outer = feeds;
    s.queues.forEach((queue, i) => {
      const item = items[queue]!;
      const feeding = edges
        .filter((e) => e.target === queue && lanes.has(e.source))
        .sort((a, b) => lanes.get(a.source)!.y - lanes.get(b.source)!.y);
      const last = i === s.queues.length - 1;
      feeding.forEach((e, k) => {
        const lane = lanes.get(e.source)!;
        const start = { x: lane.x1, y: lane.y };
        if (last) {
          // La que da a las líneas: entra de frente, por donde no está su DLQ.
          const range = dlqOf.has(queue)
            ? ([s.x + 9, s.x + QUEUE_WIDTH - DLQ_WIDTH - 9] as const)
            : ([s.x + 14, s.x + QUEUE_WIDTH - 14] as const);
          const y = s.above ? item.y + ITEM_HEIGHT : item.y;
          const wanted = (range[0] + range[1]) / 2 + spread(k, feeding.length, 16);
          const x = verticals.take(wanted, range, y, lane.y);
          put(e.id, [start, { x, y: lane.y }, { x, y }], 'right', s.above ? 'bottom' : 'top', {
            to: x - s.x - QUEUE_WIDTH / 2,
          });
          tap(lane, x, e);
          return;
        }
        // Las de detrás: por el pasillo de la izquierda, y entra de lado.
        // La de fuera entra por el lado más lejano de las líneas.
        const entry = s.above ? k : feeding.length - 1 - k;
        const y = item.y + ITEM_HEIGHT / 2 + spread(entry, feeding.length, 8);
        const nearest = s.x - FEED_GAP;
        const furthest = nearest - Math.max(18, (feeds - 1) * FEED_PITCH);
        outer -= 1;
        const x = verticals.take(nearest - outer * FEED_PITCH, [furthest, nearest], y, lane.y);
        put(e.id, [start, { x, y: lane.y }, { x, y }, { x: s.x, y }], 'right', 'left', {
          to: y - item.y - ITEM_HEIGHT / 2,
        });
        tap(lane, x, e);
      });
    });
  }

  // De la cola a quien la lee, y a su DLQ.
  for (const s of allStacks) {
    const sent = edges.find((e) => e.source === s.sender && e.target === s.queues[0]);
    if (sent) {
      const item = items[s.queues[0]!]!;
      const x = s.x + QUEUE_WIDTH / 2;
      const route = [
        { x, y: edgeOf(neighbours.get(sent.source)!) },
        { x, y: s.above ? item.y : item.y + ITEM_HEIGHT },
      ];
      put(sent.id, route, s.above ? 'bottom' : 'top', s.above ? 'top' : 'bottom', {
        from: x - s.columnX - NODE_WIDTH / 2,
      });
    }
    const n = s.owner === undefined ? undefined : neighbours.get(s.owner)!;
    s.queues.forEach((queue, i) => {
      const item = items[queue]!;
      const read = n && edges.find((e) => e.source === queue && e.target === s.owner);
      if (read) {
        const y = edgeOf(n);
        const near: Side = s.above ? 'bottom' : 'top';
        const max = n.x + NODE_WIDTH - 8;
        // Las llegadas y los giros se reparten lo que hay: con muchas colas, más juntos.
        const others = Math.max(1, s.queues.length - 1);
        const first = Math.max(s.x + 10, Math.min(s.x + QUEUE_WIDTH / 2, max - 16 * others));
        const x = first + Math.min(18, (max - first) / others) * i;
        const turnStep = Math.min(READ_PITCH, (reach[s.above ? 'above' : 'below'] - 32) / others);
        const ends = { to: x - n.x - NODE_WIDTH / 2 };
        if (i === 0) {
          const from = { x, y: s.above ? item.y : item.y + ITEM_HEIGHT };
          put(read.id, [from, { x, y }], s.above ? 'top' : 'bottom', near, {
            ...ends,
            from: x - s.x - QUEUE_WIDTH / 2,
          });
        } else {
          // Por el pasillo de la derecha hasta salir del bus, y de ahí a quien la lee.
          const turn = s.above ? -16 - turnStep * (i - 1) : height + 16 + turnStep * (i - 1);
          const from = { x: s.x + QUEUE_WIDTH, y: item.y + ITEM_HEIGHT / 2 };
          // Sin llegar a las colas de la columna de al lado.
          const side = s.x + QUEUE_WIDTH + READ_GAP;
          const end = s.columnX + columnPitch + (n.room?.right ?? 0) - COLUMN_MARGIN / 2;
          const aisle = verticals.take(
            side + READ_PITCH * (i - 1),
            [side, Math.max(side, end)],
            from.y,
            turn,
          );
          const route: Point[] = [
            from,
            { x: aisle, y: from.y },
            { x: aisle, y: turn },
            { x, y: turn },
            { x, y },
          ];
          put(read.id, route, 'right', near, ends);
        }
      }
      const dlq = dlqOf.get(queue);
      const redrive = edges.find((e) => e.source === queue && e.target === dlq);
      if (dlq !== undefined && redrive) {
        const to = items[dlq]!;
        const x = to.x + DLQ_WIDTH / 2;
        const [a, b] = s.above ? [item.y + ITEM_HEIGHT, to.y] : [item.y, to.y + DLQ_HEIGHT];
        const [from, into]: [Side, Side] = s.above ? ['bottom', 'top'] : ['top', 'bottom'];
        put(
          redrive.id,
          [
            { x, y: a },
            { x, y: b },
          ],
          from,
          into,
          { from: x - s.x - QUEUE_WIDTH / 2 },
        );
      }
    });
  }

  for (const e of edges) {
    const from = lanes.get(e.source);
    if (!from) continue;
    const start = { x: from.x1, y: from.y };
    const to = lanes.get(e.target);
    if (to) {
      // De una línea a otra (una regla de EventBridge que publica en un tópico), antes de las columnas.
      const x = verticals.take(from.x1 + 18, [from.x1 + 12, -6], from.y, to.y);
      const y = to.y + (to.y > from.y ? -TAP_GAP : TAP_GAP);
      put(e.id, [start, { x, y: from.y }, { x, y }], 'right', 'right');
      tap(from, x, e);
      tap(to, x, e);
      continue;
    }
    // Un recurso suscrito sin cola.
    const n = neighbours.get(e.target);
    if (!n) continue;
    const path = ownRoute(e.target, n, passage(e.target, n).centre, from.y).reverse();
    put(e.id, [start, ...path], 'right', n.above ? 'bottom' : 'top', {
      to: path.at(-1)!.x - n.x - NODE_WIDTH / 2,
    });
    tap(from, path[0]!.x, e);
  }

  // También cuentan las líneas: las de la última columna pueden pasar del borde de su zona.
  const right = Math.max(
    contentWidth,
    ...Object.values(items).map((i) => i.x + i.width + PADDING),
    ...Object.values(fixed.routes).flatMap((route) => route.map((p) => p.x + PADDING)),
  );
  return {
    x: -gutter,
    width: right + gutter,
    height,
    items,
    lanes: [...lanes.values()],
    fixed,
    tints,
  };
}

/**
 * Las colas que no lee nadie conocido, en columnas libres cerca de quien les envía. Si no caben, el
 * bus crece por la derecha: nada de lo demás se mueve.
 */
function placeOrphans(
  orphans: readonly string[],
  freeColumns: readonly BusNeighbour[],
  contentWidth: number,
  pitch: number,
  sendersOf: (queue: string) => number[],
): Stack[] {
  const slots = freeColumns.map((c) => ({ ...c, queues: [] as string[] }));
  let extra = contentWidth + 24;
  const extend = () => {
    slots.push({ x: extra, above: true, queues: [] }, { x: extra, above: false, queues: [] });
    extra += pitch;
  };
  for (const queue of orphans) {
    if (!slots.some((s) => s.queues.length < MAX_ORPHANS)) extend();
    const xs = sendersOf(queue);
    const wanted = xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
    // Apilar cuesta como alejarse columna y media.
    const cost = (s: (typeof slots)[number]) =>
      s.queues.length * pitch * 1.5 + Math.abs(s.x - wanted);
    const best = slots
      .filter((s) => s.queues.length < MAX_ORPHANS)
      .reduce((a, b) => (cost(b) < cost(a) ? b : a));
    best.queues.push(queue);
  }
  return slots
    .filter((s) => s.queues.length > 0)
    .map((s) => ({
      owner: undefined,
      above: s.above,
      columnX: s.x,
      x: s.x + (NODE_WIDTH - QUEUE_WIDTH) / 2,
      queues: s.queues,
    }));
}
