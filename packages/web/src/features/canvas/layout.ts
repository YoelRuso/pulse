// Disposición automática con ELK (capas de izquierda a derecha). ELK coloca los nodos y también
// traza las conexiones en ángulo recto, rodeando los nodos. Corre en un Web Worker para no
// bloquear la interfaz mientras calcula.
import type { Graph, NodeKind } from '@pulse/shared';
import ELK, { type ElkExtendedEdge } from 'elkjs/lib/elk-api.js';
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';
import type { Route } from './edgePath.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

export type Positions = Record<string, { x: number; y: number }>;

/** Lo que calcula ELK: dónde va cada nodo y por dónde pasa cada conexión (por id). */
export interface Layout {
  positions: Positions;
  routes: Record<string, Route>;
}

let elk: InstanceType<typeof ELK> | null = null;
let latest = 0;

const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.layered.spacing.nodeNodeBetweenLayers': '110',
  'elk.spacing.nodeNode': '28',
  // Conexiones en ángulo recto, con carriles separados para que no se monten unas sobre otras.
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.spacing.edgeEdge': '10',
  'elk.spacing.edgeNode': '16',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
  'elk.layered.spacing.edgeNodeBetweenLayers': '16',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  'elk.partitioning.activate': 'true',
  // Los recursos sin conexiones se quedan en su columna, no en una fila aparte.
  'elk.separateConnectedComponents': 'false',
};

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
 * Calcula la posición de cada nodo y la ruta de cada conexión. Si llega otra petición antes de
 * terminar, el resultado viejo se descarta (devuelve `null`).
 */
export async function layoutGraph(graph: Graph): Promise<Layout | null> {
  elk ??= new ELK({ workerUrl: elkWorkerUrl });
  const request = ++latest;
  const result = await elk.layout({
    id: 'root',
    layoutOptions: OPTIONS,
    children: graph.nodes.map((n) => ({
      id: n.id,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      ports: ports(n.id),
      layoutOptions: {
        'elk.partitioning.partition': String(COLUMN[n.kind]),
        'elk.portConstraints': 'FIXED_POS',
      },
    })),
    edges: graph.edges.map((e) => ({
      id: e.id,
      sources: [`${e.source}:out`],
      targets: [`${e.target}:in`],
    })),
  });
  if (request !== latest) return null;
  const positions: Positions = {};
  for (const child of result.children ?? []) {
    positions[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
  }
  // Los nodos y las conexiones cuelgan de la raíz: sus coordenadas están en el mismo sistema.
  const routes: Record<string, Route> = {};
  for (const edge of result.edges ?? []) {
    const route = routeOf(edge);
    if (route) routes[edge.id] = route;
  }
  return { positions, routes };
}
