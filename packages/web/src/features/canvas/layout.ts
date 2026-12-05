// Disposición automática con ELK (capas de izquierda a derecha). ELK corre en un Web Worker para
// no bloquear la interfaz mientras calcula.
import type { Graph, NodeKind } from '@pulse/shared';
import ELK from 'elkjs/lib/elk-api.js';
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

export type Positions = Record<string, { x: number; y: number }>;

let elk: InstanceType<typeof ELK> | null = null;
let latest = 0;

const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.layered.spacing.nodeNodeBetweenLayers': '110',
  'elk.spacing.nodeNode': '28',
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
 * Calcula la posición de cada nodo. Si llega otra petición antes de terminar, el resultado
 * viejo se descarta (devuelve `null`).
 */
export async function layoutGraph(graph: Graph): Promise<Positions | null> {
  elk ??= new ELK({ workerUrl: elkWorkerUrl });
  const request = ++latest;
  const result = await elk.layout({
    id: 'root',
    layoutOptions: OPTIONS,
    children: graph.nodes.map((n) => ({
      id: n.id,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      layoutOptions: { 'elk.partitioning.partition': String(COLUMN[n.kind]) },
    })),
    edges: graph.edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  });
  if (request !== latest) return null;
  const positions: Positions = {};
  for (const child of result.children ?? []) {
    positions[child.id] = { x: child.x ?? 0, y: child.y ?? 0 };
  }
  return positions;
}
