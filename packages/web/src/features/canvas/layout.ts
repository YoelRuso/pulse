// Disposición automática con ELK (capas de izquierda a derecha). ELK coloca los nodos y también
// traza las conexiones en ángulo recto, rodeando los nodos. Corre en un Web Worker para no
// bloquear la interfaz mientras calcula.
//
// Hay tres formas de repartir el grafo (`LayoutMode`, en `layoutModes.ts`). Construir el grafo
// de ELK y leer su resultado son funciones puras, para poder probarlas con el ELK de Node sin
// worker.
import type { Graph, NodeKind } from '@pulse/shared';
import ELK, { type ElkExtendedEdge, type ElkNode, type ElkPort } from 'elkjs/lib/elk-api.js';
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';
import type { Route } from './edgePath.js';
import type { LayoutMode } from './layoutModes.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

export type Positions = Record<string, { x: number; y: number }>;

/** Caja de un dominio, en coordenadas del lienzo. */
export interface GroupBox {
  id: string;
  label: string;
  /** Recursos que contiene, para la cabecera de la caja. */
  count: number;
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

/** Nombre de la caja de los recursos sin `group`. */
export const NO_DOMAIN = 'Sin dominio';

/** Hueco arriba de cada caja para su nombre. */
export const GROUP_LABEL_SPACE = 48;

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
export function buildElkGraph(graph: Graph, mode: LayoutMode): ElkNode {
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

  if (mode !== 'domain') {
    return {
      id: 'root',
      layoutOptions:
        mode === 'kind' ? { ...OPTIONS, 'elk.partitioning.activate': 'true' } : OPTIONS,
      children: graph.nodes.map(resource),
      edges,
    };
  }

  return domainGraph(graph, resource);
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
export function readLayout(result: ElkNode, graph: Graph): Layout {
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const edgeIds = new Set(graph.edges.map((e) => e.id));
  const positions: Positions = {};
  const routes: Record<string, Route> = {};
  const groups: GroupBox[] = [];
  // Tramos de las conexiones entre dominios, por id de conexión y letra del tramo (a, b, c).
  const segments = new Map<string, Record<string, Route>>();
  const visit = (node: ElkNode) => {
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
        count: (child.children ?? []).filter((c) => nodeIds.has(c.id)).length,
        x,
        y,
        width: child.width ?? 0,
        height: child.height ?? 0,
      });
      visit(child);
    }
  };
  visit(result);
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
 * Calcula la disposición del grafo en la forma pedida. Si llega otra petición antes de
 * terminar, el resultado viejo se descarta (devuelve `null`).
 */
export async function layoutGraph(graph: Graph, mode: LayoutMode): Promise<Layout | null> {
  elk ??= new ELK({ workerUrl: elkWorkerUrl });
  const request = ++latest;
  const dropped = graph.edges.length - knownEdges(graph).length;
  if (dropped > 0) console.warn(`${dropped} conexiones apuntan a recursos desconocidos: sin ruta`);
  const result = await elk.layout(buildElkGraph(graph, mode));
  if (request !== latest) return null;
  return readLayout(result, graph);
}
