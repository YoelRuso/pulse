// Posiciones de la vista «Por eventos» (ADR 0019): el bus en medio, las zonas encima y debajo, y las
// flechas de los eventos rectas. No usa ELK: aquí el sitio de cada cosa sale de su papel
// (`eventMap.ts`) y no de las capas del grafo. Las llamadas directas las traza `canvasRoutes.ts`,
// que rodea recursos, zonas y bus. Puro.
import type { Graph } from '@pulse/shared';
import { columnRooms, openBus, type BusNeighbour, type ColumnRoom } from './busLayout.js';
import type { FixedRoutes } from './canvasRoutes.js';
import { foldedEdgeId } from './collapse.js';
import { BUS_ID, eventMap, splitSides, zoneGrid, type Link, type ZoneGrid } from './eventMap.js';
import type { GroupBox, Layout, Positions } from './layout.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

/** Alto del bus plegado. */
export const BUS_HEIGHT = 76;
/** Lo mínimo que mide de ancho, para que quepa su nombre y algún tópico. */
const BUS_MIN_WIDTH = 920;
/** Entre el bus y las zonas: el sitio de las flechas. */
export const BUS_GAP = 104;
/** Entre recursos: los dos huecos dejan pasar una llamada directa. */
const COLUMN_GAP = 48;
const ROW_GAP = 48;
const COLUMN = NODE_WIDTH + COLUMN_GAP;
const ROW = NODE_HEIGHT + ROW_GAP;
/** Relleno de una zona. Arriba, además, el nombre, que va sobre el borde. */
export const ZONE_PADDING = { top: 30, right: 24, bottom: 20, left: 24 };
const ZONE_GAP = 56;
/** Del borde del bus al recurso que lo toca, a cada lado. */
const REACH = { above: BUS_GAP + ZONE_PADDING.bottom, below: BUS_GAP + ZONE_PADDING.top };
/** De las zonas a las aplicaciones sueltas. */
const LOOSE_GAP = 64;
/** Lo que se apartan del centro la flecha de publicar y la de escuchar si un recurso hace las dos. */
const BOTH_WAYS = 22;

/**
 * Dónde empieza el nombre de una zona: pasada la primera columna, para que no lo tache la flecha
 * que sale de su centro.
 */
const ZONE_LABEL_LEFT = ZONE_PADDING.left + NODE_WIDTH / 2 + BOTH_WAYS + 8;
/** Lo que mide el nombre, a ojo: en 13 px, unos 8 px por letra, y la cuenta de recursos. */
const labelWidth = (label: string) => label.length * 8 + 56;

const zoneWidth = (label: string, columns: number, extra: number, labelLeft: number) =>
  Math.max(
    ZONE_PADDING.left + columns * COLUMN - COLUMN_GAP + extra + ZONE_PADDING.right,
    labelLeft + labelWidth(label) + ZONE_PADDING.right,
  );

/**
 * `folded`: el bus es una barra con la suma de lo que tiene dentro. Desplegado (`busLayout.ts`) enseña
 * sus líneas y sus colas; lo de fuera se aparta en vertical, pero no cambia de columna.
 */
export function eventLayout(graph: Graph, folded = true): Layout {
  const map = eventMap(graph);
  const zoneById = new Map(map.zones.map((z) => [z.id, z]));
  const zoneOf = new Map(map.zones.flatMap((z) => z.members.map((id) => [id, z.id] as const)));
  const calledFromOutside = new Set(
    map.direct.filter((l) => zoneOf.get(l.source) !== zoneOf.get(l.target)).map((l) => l.target),
  );
  const grids = new Map<string, ZoneGrid>(
    map.zones.map((z) => [z.id, zoneGrid(z.members, map.touches, map.direct, calledFromOutside)]),
  );

  // Quien lee muchas colas necesita una columna más ancha para sus líneas.
  const rooms = columnRooms(graph, map.touches, COLUMN);
  const roomsOf = new Map<string, Map<number, ColumnRoom>>(
    [...grids].map(([zone, { cells }]) => [
      zone,
      new Map(
        [...cells].flatMap(([id, { column }]) => {
          const room = rooms.get(id);
          return room ? [[column, room] as const] : [];
        }),
      ),
    ]),
  );
  /** Lo que se ensanchan las columnas de una zona hasta `column`, sin contarla. */
  const extraBefore = (zone: string, column: number) =>
    [...roomsOf.get(zone)!].reduce((sum, [c, r]) => sum + (c < column ? r.left + r.right : 0), 0);

  // Las zonas a las que llama una misma aplicación suelta cuentan como unidas, y el doble: es la
  // entrada al sistema, y su llamada no debería rodear el bus.
  const calledBy = (app: string) => [
    ...new Set(
      map.direct
        .filter((l) => l.source === app || l.target === app)
        .map((l) => zoneOf.get(l.source === app ? l.target : l.source))
        .filter((z) => z !== undefined),
    ),
  ];
  const zoneLinks: (Link & { weight?: number })[] = [
    ...map.direct.flatMap((l) => {
      const source = zoneOf.get(l.source);
      const target = zoneOf.get(l.target);
      return source && target && source !== target ? [{ source, target }] : [];
    }),
    ...map.loose.flatMap((app) => {
      const zones = calledBy(app);
      return zones.slice(1).map((target, i) => ({ source: zones[i]!, target, weight: 2 }));
    }),
  ];
  const split = splitSides(
    map.zones.map((z) => ({ id: z.id, columns: grids.get(z.id)!.columns })),
    zoneLinks,
  );

  // La entrada al sistema se lee arriba: el lado con más aplicaciones sueltas va encima.
  const entries = (ids: readonly string[]) =>
    map.loose.filter((app) => ids.includes(calledBy(app)[0] ?? '')).length;
  const sides =
    entries(split.bottom) > entries(split.top) ? { top: split.bottom, bottom: split.top } : split;

  const labelLeftOf = (id: string) => ZONE_LABEL_LEFT + (roomsOf.get(id)!.get(0)?.left ?? 0);
  const widthOf = (id: string) =>
    zoneWidth(
      zoneById.get(id)!.label,
      grids.get(id)!.columns,
      extraBefore(id, Infinity),
      labelLeftOf(id),
    );
  const sideWidth = (ids: readonly string[]) =>
    ids.reduce((sum, id) => sum + widthOf(id), 0) + Math.max(0, ids.length - 1) * ZONE_GAP;
  const width = Math.max(BUS_MIN_WIDTH, sideWidth(sides.top), sideWidth(sides.bottom));

  const positions: Positions = {};
  const groups: GroupBox[] = [];
  const above = new Set(sides.top);
  const zoneX = new Map<string, number>();
  for (const ids of [sides.top, sides.bottom]) {
    let x = Math.round((width - sideWidth(ids)) / 2);
    for (const id of ids) {
      zoneX.set(id, x);
      x += widthOf(id) + ZONE_GAP;
    }
  }
  const columnX = (zone: string, column: number) =>
    zoneX.get(zone)! +
    ZONE_PADDING.left +
    column * COLUMN +
    extraBefore(zone, column) +
    (roomsOf.get(zone)!.get(column)?.left ?? 0);

  const hasBus = map.bus.length > 0;
  const open =
    hasBus && !folded ? openBus(graph, ...busColumns(), width, COLUMN, REACH) : undefined;
  const busHeight = hasBus ? (open?.height ?? BUS_HEIGHT) : 0;
  /** Las columnas de quien toca el bus, y las que quedan libres. */
  function busColumns(): [Map<string, BusNeighbour>, BusNeighbour[]] {
    const neighbours = new Map<string, BusNeighbour>();
    const free: BusNeighbour[] = [];
    for (const [id, grid] of grids) {
      const used = new Set<number>();
      for (const [member, { column }] of grid.cells) {
        if (!map.touches.has(member)) continue;
        const room = rooms.get(member);
        neighbours.set(member, {
          x: columnX(id, column),
          above: above.has(id),
          ...(room ? { room } : {}),
        });
        used.add(column);
      }
      for (let column = 0; column < grid.columns; column++) {
        if (!used.has(column)) free.push({ x: columnX(id, column), above: above.has(id) });
      }
    }
    return [neighbours, free];
  }
  if (hasBus) {
    groups.push({
      id: BUS_ID,
      label: 'Bus de eventos',
      count: map.bus.length,
      parent: null,
      folded,
      x: open?.x ?? 0,
      y: 0,
      width: open?.width ?? width,
      height: busHeight,
    });
  }

  /** Hasta dónde llegan las zonas de cada lado, para poner por fuera las aplicaciones sueltas. */
  let highest = -BUS_GAP;
  let lowest = busHeight + BUS_GAP;
  for (const ids of [sides.top, sides.bottom]) {
    for (const id of ids) {
      const zone = zoneById.get(id)!;
      const { cells, rows } = grids.get(id)!;
      const height = ZONE_PADDING.top + rows * ROW - ROW_GAP + ZONE_PADDING.bottom;
      const top = above.has(id) ? -BUS_GAP - height : busHeight + BUS_GAP;
      for (const [member, { column, row }] of cells) {
        // La fila 0 es la más cercana al bus: abajo del todo en las zonas de encima.
        const line = above.has(id) ? rows - 1 - row : row;
        positions[member] = {
          x: columnX(id, column),
          y: top + ZONE_PADDING.top + line * ROW,
        };
      }
      const box = { x: zoneX.get(id)!, y: top, width: widthOf(id), height };
      groups.push({
        id,
        label: zone.label,
        count: zone.members.length,
        parent: null,
        zone: true,
        labelLeft: labelLeftOf(id),
        ...box,
      });
      highest = Math.min(highest, top);
      lowest = Math.max(lowest, top + height);
    }
  }

  placeLoose(map.loose, map.direct, positions, (app) => above.has(calledBy(app)[0] ?? ''), {
    top: highest - LOOSE_GAP - NODE_HEIGHT,
    bottom: lowest + LOOSE_GAP,
  });

  if (open) {
    for (const [id, { x, y }] of Object.entries(open.items)) positions[id] = { x, y };
    return { positions, routes: {}, groups, fixed: open.fixed, bus: open };
  }
  return { positions, routes: {}, groups, fixed: busRoutes(map.touches, positions, width) };
}

/** Las aplicaciones sueltas, cada una centrada sobre lo que llama y sin montarse. */
function placeLoose(
  loose: readonly string[],
  direct: readonly Link[],
  positions: Positions,
  isAbove: (app: string) => boolean,
  rows: { top: number; bottom: number },
) {
  for (const side of [true, false]) {
    const wanted = loose
      .filter((app) => isAbove(app) === side)
      .map((app) => {
        const xs = direct
          .filter((l) => l.source === app || l.target === app)
          .map((l) => positions[l.source === app ? l.target : l.source]?.x)
          .filter((x) => x !== undefined);
        return { app, x: Math.round(xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)) };
      })
      .sort((a, b) => a.x - b.x);
    let next = -Infinity;
    for (const { app, x: centred } of wanted) {
      const x = Math.max(next, centred);
      positions[app] = { x, y: side ? rows.top : rows.bottom };
      next = x + COLUMN;
    }
  }
}

/**
 * Las flechas entre los recursos y el bus, rectas. Quien publica y además escucha tiene dos, una a
 * cada lado de su centro.
 */
function busRoutes(
  touches: ReadonlyMap<string, { publishes: boolean; listens: boolean }>,
  positions: Positions,
  busWidth: number,
): FixedRoutes {
  const fixed: FixedRoutes = { routes: {}, sides: {}, ends: {} };
  for (const [id, touch] of touches) {
    const p = positions[id];
    if (!p) continue;
    const isAbove = p.y < 0;
    const near = isAbove ? 'bottom' : 'top';
    const far = isAbove ? 'top' : 'bottom';
    const apart = touch.publishes && touch.listens ? BOTH_WAYS : 0;
    const line = (offset: number) => {
      const x = p.x + NODE_WIDTH / 2 + offset;
      return {
        resource: { x, y: isAbove ? p.y + NODE_HEIGHT : p.y },
        bus: { x, y: isAbove ? 0 : BUS_HEIGHT },
        along: x - busWidth / 2,
      };
    };
    if (touch.publishes) {
      const edge = foldedEdgeId(id, BUS_ID);
      const { resource, bus, along } = line(-apart);
      fixed.routes[edge] = [resource, bus];
      fixed.sides[edge] = { from: near, to: far };
      fixed.ends[edge] = { from: -apart, to: along };
    }
    if (touch.listens) {
      const edge = foldedEdgeId(BUS_ID, id);
      const { resource, bus, along } = line(apart);
      fixed.routes[edge] = [bus, resource];
      fixed.sides[edge] = { from: far, to: near };
      fixed.ends[edge] = { from: along, to: apart };
    }
  }
  return fixed;
}
