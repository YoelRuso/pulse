// Disposición automática con ELK (capas de izquierda a derecha). ELK coloca los nodos y también
// traza las conexiones en ángulo recto, rodeando los nodos. Corre en un Web Worker para no
// bloquear la interfaz mientras calcula.
//
// Hay varias formas de repartir el grafo (`LayoutMode`, en `layoutModes.ts`). Construir el grafo
// de ELK y leer su resultado son funciones puras, para poder probarlas con el ELK de Node sin
// worker. «Por eventos» no usa ELK: sus posiciones salen de `eventLayout.ts`.
import type { Graph, NodeKind } from '@pulse/shared';
import ELK, { type ElkExtendedEdge, type ElkNode, type ElkPort } from 'elkjs/lib/elk-api.js';
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';
import type { OpenBus } from './busLayout.js';
import type { FixedRoutes } from './canvasRoutes.js';
import type { Route } from './edgePath.js';
import { eventLayout } from './eventLayout.js';
import { BUS_ID, eventMembership } from './eventMap.js';
import type { LayoutMode } from './layoutModes.js';
import { FOLDED_LABEL_WIDTH, FOLDED_SIZE, NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';
import { NO_DOMAIN, SECTIONS, sectionBoxId, serviceGroups, type Section } from './serviceGroups.js';

export type Positions = Record<string, { x: number; y: number }>;

/** Caja de un dominio, en coordenadas del lienzo. */
export interface GroupBox {
  id: string;
  label: string;
  /** Recursos que contiene (también los de sus subcajas), para la cabecera de la caja. */
  count: number;
  /** La caja que la contiene: en «Por servicio», las subcajas están dentro de su servicio. */
  parent: string | null;
  /** Aclaración junto al nombre, como «deducido del nombre». */
  note?: string | undefined;
  /** Plegada: una tarjeta sin recursos dentro (`collapse.ts`). */
  folded?: boolean | undefined;
  /** Zona de «Por eventos»: su nombre va sobre el borde y no se pliega. */
  zone?: boolean | undefined;
  /** Dónde empieza el nombre de una zona, para que no lo tache la flecha de su primera columna. */
  labelLeft?: number | undefined;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Lo que calcula ELK: dónde va cada nodo, por dónde pasa cada conexión y las cajas. */
export interface Layout {
  positions: Positions;
  routes: Record<string, Route>;
  groups: GroupBox[];
  /** Conexiones que no se pueden volver a trazar: las flechas del bus en «Por eventos». */
  fixed?: FixedRoutes | undefined;
  /** El bus de «Por eventos» desplegado: sus líneas y lo que mide cada cosa de dentro. */
  bus?: OpenBus | undefined;
}

let elk: InstanceType<typeof ELK> | null = null;
let latest = 0;

const OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  // Sin cortar en filas el grafo crece a lo ancho: el hueco entre columnas es el justo para que
  // se lean las esquinas y los troncos.
  'elk.layered.spacing.nodeNodeBetweenLayers': '80',
  'elk.spacing.nodeNode': '28',
  // Conexiones en ángulo recto, con carriles separados para que no se monten unas sobre otras.
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.spacing.edgeEdge': '10',
  'elk.spacing.edgeNode': '16',
  // Las conexiones que salen del mismo recurso comparten tronco y se abren justo antes de
  // llegar: se lee como una sola salida que se reparte, no como un haz de líneas paralelas.
  'elk.layered.mergeEdges': 'true',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
  'elk.layered.spacing.edgeNodeBetweenLayers': '16',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  // Los recursos sin conexiones se quedan en su columna, no en una fila aparte.
  'elk.separateConnectedComponents': 'false',
  // Todas las coordenadas del resultado, relativas al lienzo (no a la caja que las contiene).
  'elk.json.shapeCoords': 'ROOT',
  'elk.json.edgeCoords': 'ROOT',
};

/** Prefijo de los ids de las cajas, para que no choquen con los de los recursos. */
const GROUP_PREFIX = 'group:';

/** Separa el id de una conexión del tramo en que se parte para cruzar cajas (ver `domainGraph`). */
const SEGMENT = '~seg~';

/** Hueco arriba de cada caja para su nombre. */
export const GROUP_LABEL_SPACE = 48;

/** Hueco arriba de cada subcaja para su nombre, más discreto que el de la caja. */
export const SECTION_LABEL_SPACE = 30;

/** Lo que el nombre de una caja plegada sobresale de ella por cada lado. */
const FOLDED_SIDE = (FOLDED_LABEL_WIDTH - FOLDED_SIZE) / 2;
/**
 * Lo que se le añade por debajo para el nombre. Menos de lo que mide: el resto sale de la separación
 * entre cajas, que ya deja sitio, y así el plano no crece tanto a lo alto.
 */
const FOLDED_BELOW = 28;

/**
 * Pliega las cajas de primer nivel de `folded`: se quedan sin recursos, sin subcajas y sin
 * conexiones dentro, con el tamaño de una tarjeta y el sitio de su nombre (`readLayout` lo quita). Conservan sus puertos: en «Por dominio» el
 * cable entre cajas sigue llegando a ellas.
 */
function foldElk(root: ElkNode, folded: ReadonlySet<string>): ElkNode {
  if (folded.size === 0) return root;
  return {
    ...root,
    // Un cable entre dos tarjetas pasa también junto al nombre de la de arriba.
    layoutOptions: { ...root.layoutOptions, 'elk.spacing.edgeNode': '30' },
    children: (root.children ?? []).map((box) => {
      if (!folded.has(box.id)) return box;
      const { children: _c, edges: _e, layoutOptions, ...rest } = box;
      const constraint = layoutOptions?.['elk.portConstraints'];
      return {
        ...rest,
        width: FOLDED_SIZE + 2 * FOLDED_SIDE,
        height: FOLDED_SIZE + FOLDED_BELOW,
        ...(constraint ? { layoutOptions: { 'elk.portConstraints': constraint } } : {}),
      };
    }),
  };
}

/** Nombre de cada subcaja de «Por servicio». En una caja sin servicio no se publica: se tiene. */
export function sectionLabel(section: Section, owned: boolean): string {
  switch (section) {
    case 'triggers':
      return 'Disparadores';
    case 'service':
      return 'Servicio';
    case 'publishes':
      return owned ? 'Publica' : 'Tópicos y buses';
    case 'queues':
      return 'Colas';
    case 'dlq':
      return 'DLQ';
    case 'other':
      return 'Otros';
  }
}

/**
 * Columna de cada tipo de recurso: quien origina a la izquierda, mensajería en el centro y
 * almacenamiento a la derecha. Así el grafo se lee igual en cualquier proyecto.
 */
const COLUMN: Record<NodeKind, number> = {
  app: 0,
  container: 1,
  apigateway: 1,
  topic: 2,
  eventbus: 2,
  schedule: 2,
  queue: 3,
  stream: 3,
  lambda: 4,
  statemachine: 4,
  bucket: 5,
  table: 5,
  // Sin saber qué hace, se pone con el almacenamiento: al final del recorrido.
  other: 5,
};

/** Rejilla sencilla por columnas de tipo, por si ELK no puede calcular la disposición. */
export function gridLayout(graph: Graph): Positions {
  const rows = new Map<number, number>();
  const positions: Positions = {};
  for (const n of graph.nodes) {
    const column = COLUMN[n.kind];
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    positions[n.id] = { x: column * (NODE_WIDTH + 110), y: row * (NODE_HEIGHT + 28) };
  }
  return positions;
}

/**
 * Cada nodo tiene una entrada a la izquierda y una salida a la derecha, a media altura: donde
 * React Flow pinta sus puntos de conexión. Así ELK sabe que una conexión que vuelve hacia atrás
 * tiene que rodear el nodo en lugar de atravesarlo.
 */
function ports(id: string) {
  const y = NODE_HEIGHT / 2;
  return [
    { id: `${id}:in`, x: 0, y, width: 0, height: 0, layoutOptions: { 'elk.port.side': 'WEST' } },
    {
      id: `${id}:out`,
      x: NODE_WIDTH,
      y,
      width: 0,
      height: 0,
      layoutOptions: { 'elk.port.side': 'EAST' },
    },
  ];
}

/** Une los tramos de una conexión en una sola ruta de puntos. */
export function routeOf(edge: ElkExtendedEdge): Route | null {
  const route: Route = [];
  for (const section of edge.sections ?? []) {
    if (route.length === 0) route.push(section.startPoint);
    route.push(...(section.bendPoints ?? []), section.endPoint);
  }
  return route.length >= 2 ? route.map(({ x, y }) => ({ x, y })) : null;
}

/**
 * Conexiones cuyos dos extremos existen. Una que apunte a un recurso desconocido haría fallar a
 * ELK entero (no encuentra el puerto); así solo esa conexión se queda sin ruta.
 */
function knownEdges(graph: Graph): Graph['edges'] {
  const ids = new Set(graph.nodes.map((n) => n.id));
  return graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
}

/** El grafo que se le pasa a ELK para cada forma de repartir. */
export function buildElkGraph(
  graph: Graph,
  mode: LayoutMode,
  folded: ReadonlySet<string> = new Set(),
): ElkNode {
  const resource = (n: Graph['nodes'][number]): ElkNode => ({
    id: n.id,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    ports: ports(n.id),
    layoutOptions: {
      'elk.portConstraints': 'FIXED_POS',
      ...(mode === 'kind' ? { 'elk.partitioning.partition': String(COLUMN[n.kind]) } : {}),
    },
  });
  const edges = knownEdges(graph).map((e) => ({
    id: e.id,
    sources: [`${e.source}:out`],
    targets: [`${e.target}:in`],
  }));

  if (mode === 'service') return foldElk(serviceGraph(graph, resource), folded);
  if (mode !== 'domain') {
    return {
      id: 'root',
      layoutOptions:
        mode === 'kind' ? { ...OPTIONS, 'elk.partitioning.activate': 'true' } : OPTIONS,
      children: graph.nodes.map(resource),
      edges,
    };
  }

  return foldElk(domainGraph(graph, resource), folded);
}

/**
 * Por dominio: una caja por grupo con sus recursos dentro; los que no tienen grupo, en una caja
 * «Sin dominio».
 *
 * Cada caja se reparte por su cuenta, de izquierda a derecha y sin cortarse en filas (cortar
 * obliga a líneas que vuelven hacia atrás), y las cajas se apilan de arriba abajo. Para que ELK
 * trace también las conexiones entre dominios, cada una se parte en tres tramos que pasan por
 * puertos en el borde de las cajas: del recurso a la salida de su caja (abajo), el cable de caja
 * a caja, y de la entrada de la otra caja (arriba) al recurso. El cable es uno por pareja de
 * cajas y lo comparten todas sus conexiones. `readLayout` vuelve a unir los tramos.
 */
function domainGraph(graph: Graph, resource: (n: Graph['nodes'][number]) => ElkNode): ElkNode {
  const boxes = new Map<
    string,
    ElkNode & { children: ElkNode[]; ports: ElkPort[]; edges: ElkExtendedEdge[] }
  >();
  const boxOf = new Map<string, string>();
  for (const n of graph.nodes) {
    // Los recursos sin dominio van juntos en otra caja: sueltos en la raíz, ELK no respeta sus
    // puertos al apilar de arriba abajo y la conexión no saldría de su sitio.
    const name = n.group || NO_DOMAIN;
    const id = boxIdOf(n);
    let box = boxes.get(id);
    if (!box) {
      box = {
        id,
        labels: [{ text: name }],
        children: [],
        ports: [],
        edges: [],
        layoutOptions: {
          ...OPTIONS,
          'elk.portConstraints': 'FIXED_SIDE',
          'elk.padding': `[top=${GROUP_LABEL_SPACE},left=20,bottom=20,right=20]`,
        },
      };
      boxes.set(id, box);
    }
    box.children.push(resource(n));
    boxOf.set(n.id, id);
  }

  // Un solo cable por pareja de cajas: todas las conexiones de un dominio a otro salen por el
  // mismo puerto y entran por el mismo. Dentro de cada caja ELK las junta en un tronco
  // (`mergeEdges`), así que entre dominios se ve una línea y no un haz de paralelas.
  const between = new Map<string, ElkExtendedEdge>();
  for (const e of knownEdges(graph)) {
    const fromId = boxOf.get(e.source) ?? '';
    const toId = boxOf.get(e.target) ?? '';
    const from = boxes.get(fromId);
    const to = boxes.get(toId);
    const out = `${e.source}:out`;
    const into = `${e.target}:in`;
    if (!from || !to) continue;
    if (from === to) {
      from.edges.push({ id: e.id, sources: [out], targets: [into] });
      continue;
    }
    // El mismo id que calcula `cablesOf` al leer el resultado.
    const pair = cableId(fromId, toId);
    const exit = pair + SEGMENT + 'exit';
    const entry = pair + SEGMENT + 'entry';
    if (!between.has(pair)) {
      from.ports.push({ id: exit, layoutOptions: { 'elk.port.side': 'SOUTH' } });
      to.ports.push({ id: entry, layoutOptions: { 'elk.port.side': 'NORTH' } });
      between.set(pair, { id: pair + SEGMENT + 'b', sources: [exit], targets: [entry] });
    }
    from.edges.push({ id: e.id + SEGMENT + 'a', sources: [out], targets: [exit] });
    to.edges.push({ id: e.id + SEGMENT + 'c', sources: [entry], targets: [into] });
  }

  return {
    id: 'root',
    layoutOptions: {
      ...OPTIONS,
      'elk.hierarchyHandling': 'SEPARATE_CHILDREN',
      'elk.direction': 'DOWN',
      'elk.spacing.nodeNode': '40',
    },
    children: [...boxes.values()],
    edges: [...between.values()],
  };
}

/**
 * Por servicio: una caja por dueño (`serviceGroups.ts`) y, dentro, sus subcajas en columnas fijas
 * (Servicio, Publica, Colas, DLQ, Otros). Cada subcaja es una columna de recursos.
 *
 * Las cajas se reparten de izquierda a derecha según las conexiones entre ellas: quien publica a
 * la izquierda de quien lee. ELK solo coloca; las conexiones las traza el trazador propio
 * (`canvasRoutes.ts`), que rodea cajas y subcajas.
 */
function serviceGraph(graph: Graph, resource: (n: Graph['nodes'][number]) => ElkNode): ElkNode {
  const { boxes, placement } = serviceGroups(graph);
  const owned = new Map(boxes.map((b) => [b.id, b.ownerId !== null || b.inferred]));
  const sections = new Map<string, ElkNode & { children: ElkNode[] }>();
  const boxNodes = new Map(
    boxes.map((b) => [
      b.id,
      {
        id: b.id,
        labels: [{ text: b.label }, ...(b.inferred ? [{ text: 'deducido del nombre' }] : [])],
        children: [] as ElkNode[],
        layoutOptions: {
          ...OPTIONS,
          'elk.partitioning.activate': 'true',
          'elk.layered.spacing.nodeNodeBetweenLayers': '56',
          'elk.padding': `[top=${GROUP_LABEL_SPACE},left=16,bottom=16,right=16]`,
        },
      },
    ]),
  );
  for (const n of graph.nodes) {
    const p = placement.get(n.id);
    const box = p && boxNodes.get(p.box);
    if (!p || !box) continue;
    const id = sectionBoxId(p.box, p.section);
    let section = sections.get(id);
    if (!section) {
      section = {
        id,
        labels: [{ text: sectionLabel(p.section, owned.get(p.box) ?? false) }],
        children: [],
        layoutOptions: {
          ...OPTIONS,
          // Sin conexiones dentro: todos en la misma capa, es decir, en columna.
          'elk.spacing.nodeNode': '28',
          'elk.padding': `[top=${SECTION_LABEL_SPACE},left=12,bottom=12,right=12]`,
          'elk.partitioning.partition': String(SECTIONS.indexOf(p.section)),
        },
      };
      sections.set(id, section);
      box.children.push(section);
    }
    // Sin puertos: aquí ELK no traza conexiones.
    const { ports: _ports, layoutOptions: _options, ...plain } = resource(n);
    section.children.push(plain);
  }

  // Una conexión por pareja de cajas, para ordenarlas de izquierda a derecha.
  const between = new Map<string, ElkExtendedEdge>();
  for (const e of knownEdges(graph)) {
    const from = placement.get(e.source)?.box;
    const to = placement.get(e.target)?.box;
    if (!from || !to || from === to) continue;
    const id = `box-edge:${cableId(from, to)}`;
    if (!between.has(id)) between.set(id, { id, sources: [from], targets: [to] });
  }

  return {
    id: 'root',
    layoutOptions: {
      ...OPTIONS,
      'elk.hierarchyHandling': 'SEPARATE_CHILDREN',
      'elk.layered.spacing.nodeNodeBetweenLayers': '96',
      'elk.spacing.nodeNode': '56',
    },
    children: [...boxNodes.values()].filter((b) => b.children.length > 0),
    edges: [...between.values()],
  };
}

/**
 * Las cajas que contienen a cada recurso, de fuera adentro: una en «Por dominio», la de su
 * servicio y su subcaja en «Por servicio», el bus o su zona en «Por eventos», ninguna en las demás.
 */
export function membership(graph: Graph, mode: LayoutMode | null): Map<string, string[]> {
  if (mode === 'domain') return new Map(graph.nodes.map((n) => [n.id, [boxIdOf(n)]]));
  if (mode === 'events') return eventMembership(graph);
  if (mode !== 'service') return new Map();
  const { placement } = serviceGroups(graph);
  return new Map([...placement].map(([id, p]) => [id, [p.box, sectionBoxId(p.box, p.section)]]));
}

/** Id de la caja de un recurso en «Por dominio». */
export function boxIdOf(n: Graph['nodes'][number]): string {
  return GROUP_PREFIX + (n.group || NO_DOMAIN);
}

/** Id del cable que une dos cajas (ver `domainGraph`). */
function cableId(from: string, to: string): string {
  // En JSON: un nombre de dominio con cualquier carácter no puede confundirse con otro par.
  return JSON.stringify([from, to]);
}

/** Cable entre cajas por el que pasa cada conexión, o nada si se queda dentro de su caja. */
function cablesOf(graph: Graph): Map<string, string> {
  const box = new Map(graph.nodes.map((n) => [n.id, boxIdOf(n)]));
  const cables = new Map<string, string>();
  for (const e of graph.edges) {
    const from = box.get(e.source);
    const to = box.get(e.target);
    if (from && to && from !== to) cables.set(e.id, cableId(from, to));
  }
  return cables;
}

/**
 * Lee el resultado de ELK (con coordenadas de lienzo) y lo separa en recursos, rutas y cajas.
 * Lo que no es un recurso ni una conexión de `graph` lo ha creado `domainGraph`: así un id real
 * nunca se confunde con una caja o un tramo, se llame como se llame.
 */
export function readLayout(
  result: ElkNode,
  graph: Graph,
  folded: ReadonlySet<string> = new Set(),
): Layout {
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const edgeIds = new Set(graph.edges.map((e) => e.id));
  const positions: Positions = {};
  const routes: Record<string, Route> = {};
  const groups: GroupBox[] = [];
  // Tramos de las conexiones entre dominios, por id de conexión y letra del tramo (a, b, c).
  const segments = new Map<string, Record<string, Route>>();
  const countResources = (node: ElkNode): number =>
    (node.children ?? []).reduce((sum, c) => sum + (nodeIds.has(c.id) ? 1 : countResources(c)), 0);
  const visit = (node: ElkNode, parent: string | null) => {
    for (const edge of node.edges ?? []) {
      const route = routeOf(edge);
      if (!route) continue;
      if (edgeIds.has(edge.id)) {
        routes[edge.id] = route;
        continue;
      }
      const cut = edge.id.lastIndexOf(SEGMENT);
      if (cut < 0) continue;
      const id = edge.id.slice(0, cut);
      segments.set(id, { ...segments.get(id), [edge.id.slice(cut + SEGMENT.length)]: route });
    }
    for (const child of node.children ?? []) {
      const x = child.x ?? 0;
      const y = child.y ?? 0;
      if (nodeIds.has(child.id)) {
        positions[child.id] = { x, y };
        continue;
      }
      groups.push({
        id: child.id,
        label: child.labels?.[0]?.text ?? NO_DOMAIN,
        count: countResources(child),
        parent,
        note: child.labels?.[1]?.text,
        folded: folded.has(child.id),
        ...(folded.has(child.id)
          ? { x: x + FOLDED_SIDE, y, width: FOLDED_SIZE, height: FOLDED_SIZE }
          : { x, y, width: child.width ?? 0, height: child.height ?? 0 }),
      });
      visit(child, child.id);
    }
  };
  visit(result, null);
  for (const [id, cable] of cablesOf(graph)) {
    const parts = segments.get(id);
    const b = segments.get(cable)?.b;
    if (!parts?.a || !b || !parts.c) continue;
    // Cada tramo empieza donde acaba el anterior: ese punto (el del puerto) no se repite.
    routes[id] = [...parts.a, ...b.slice(1), ...parts.c.slice(1)];
  }
  return { positions, routes, groups };
}

/**
 * En «Por servicio», cada DLQ a la altura de la cola de la que sale: la conexión entre las dos
 * queda recta y no cruza a las demás. ELK apila cada subcaja por su cuenta y no lo sabe hacer.
 * Después se vuelven a ajustar las subcajas y las cajas a lo que tienen dentro. Puro.
 */
export function alignDlqs(layout: Layout, graph: Graph): Layout {
  const members = membership(graph, 'service');
  const positions = { ...layout.positions };
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const taken = new Set<string>();
  for (const e of graph.edges) {
    const dlq = byId.get(e.target);
    const queue = byId.get(e.source);
    if (!dlq?.dlq || queue?.kind !== 'queue' || taken.has(dlq.id)) continue;
    const from = positions[queue.id];
    const to = positions[dlq.id];
    if (!from || !to || members.get(queue.id)?.[0] !== members.get(dlq.id)?.[0]) continue;
    positions[dlq.id] = { x: to.x, y: from.y };
    taken.add(dlq.id);
  }
  if (taken.size === 0) return layout;

  // Las subcajas, a lo que tienen dentro; las cajas, a sus subcajas. Con el mismo relleno que ELK.
  const inside = new Map<string, { x: number; y: number }[]>();
  for (const [id, chain] of members) {
    const p = positions[id];
    const section = chain[1];
    if (p && section) inside.set(section, [...(inside.get(section) ?? []), p]);
  }
  const fit = (rects: { x: number; y: number; width: number; height: number }[]) => ({
    x: Math.min(...rects.map((r) => r.x)),
    y: Math.min(...rects.map((r) => r.y)),
    right: Math.max(...rects.map((r) => r.x + r.width)),
    bottom: Math.max(...rects.map((r) => r.y + r.height)),
  });
  const groups = layout.groups.map((g) => {
    const points = inside.get(g.id);
    if (g.parent === null || !points) return g;
    const b = fit(points.map((p) => ({ ...p, width: NODE_WIDTH, height: NODE_HEIGHT })));
    const y = b.y - SECTION_LABEL_SPACE;
    return { ...g, x: b.x - 12, y, width: b.right - b.x + 24, height: b.bottom + 12 - y };
  });
  const result = groups.map((g) => {
    if (g.parent !== null) return g;
    const children = groups.filter((c) => c.parent === g.id);
    if (children.length === 0) return g;
    const b = fit(children);
    const y = b.y - GROUP_LABEL_SPACE;
    return { ...g, x: b.x - 16, y, width: b.right - b.x + 32, height: b.bottom + 16 - y };
  });
  return { ...layout, positions, groups: result };
}

/**
 * Calcula la disposición del grafo en la forma pedida. Si llega otra petición antes de
 * terminar, el resultado viejo se descarta (devuelve `null`).
 */
export async function layoutGraph(
  graph: Graph,
  mode: LayoutMode,
  folded: ReadonlySet<string> = new Set(),
): Promise<Layout | null> {
  // También cuenta como petición: descarta la de ELK que siguiera en marcha.
  const request = ++latest;
  if (mode === 'events') return eventLayout(graph, folded.has(BUS_ID));
  elk ??= new ELK({ workerUrl: elkWorkerUrl });
  const dropped = graph.edges.length - knownEdges(graph).length;
  if (dropped > 0) console.warn(`${dropped} conexiones apuntan a recursos desconocidos: sin ruta`);
  const result = await elk.layout(buildElkGraph(graph, mode, folded));
  if (request !== latest) return null;
  const layout = readLayout(result, graph, folded);
  return mode === 'service' ? alignDlqs(layout, graph) : layout;
}
