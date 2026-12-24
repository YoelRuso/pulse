// La arquitectura que sale en la web: una tienda pequeña, con los mismos tipos de recurso, colores
// e iconos que el lienzo de Pulse.
import type { SceneText } from '../content/types.js';

export const NODE_W = 210;
export const NODE_H = 58;

export type Kind = 'container' | 'topic' | 'queue' | 'lambda' | 'bucket' | 'schedule';

export interface WorldNode {
  kind: Kind;
  x: number;
  y: number;
  label: string;
}

export const NODES = {
  api: { kind: 'container', x: 0, y: 160, label: 'api' },
  topic: { kind: 'topic', x: 320, y: 160, label: 'orders-events' },
  billing: { kind: 'queue', x: 640, y: 0, label: 'billing-q' },
  stock: { kind: 'queue', x: 640, y: 220, label: 'stock-q' },
  mail: { kind: 'queue', x: 640, y: 340, label: 'mail-q' },
  dlq: { kind: 'queue', x: 960, y: -150, label: 'billing-dlq' },
  charge: { kind: 'lambda', x: 960, y: 0, label: 'charge-card' },
  reserve: { kind: 'lambda', x: 960, y: 220, label: 'reserve-stock' },
  notify: { kind: 'lambda', x: 960, y: 340, label: 'send-email' },
  invoices: { kind: 'bucket', x: 1280, y: 0, label: 'invoices' },
  inventory: { kind: 'container', x: 1280, y: 220, label: 'inventory' },
  nightly: { kind: 'schedule', x: 640, y: 460, label: 'nightly' },
  report: { kind: 'lambda', x: 960, y: 460, label: 'daily-report' },
  reports: { kind: 'bucket', x: 1280, y: 460, label: 'reports' },
} as const satisfies Record<string, WorldNode>;
export type NodeId = keyof typeof NODES;

export const EDGES = {
  publish: ['api', 'topic'],
  toBilling: ['topic', 'billing'],
  toStock: ['topic', 'stock'],
  toMail: ['topic', 'mail'],
  charge: ['billing', 'charge'],
  giveUp: ['billing', 'dlq'],
  invoice: ['charge', 'invoices'],
  reserve: ['stock', 'reserve'],
  update: ['reserve', 'inventory'],
  notify: ['mail', 'notify'],
  nightly: ['nightly', 'report'],
  report: ['report', 'reports'],
} as const satisfies Record<string, readonly [NodeId, NodeId]>;
export type EdgeId = keyof typeof EDGES;

/** El nombre de cada recurso; los dos servicios propios llevan uno para personas, traducido. */
export function labelOf(id: NodeId, text: SceneText): string {
  if (id === 'api') return text.api;
  if (id === 'inventory') return text.stock;
  return NODES[id].label;
}

/** El trazo de una conexión: sale por la derecha, entra por la izquierda, con esquinas suaves. */
export function edgePath(id: EdgeId): string {
  const [from, to] = EDGES[id];
  const x1 = NODES[from].x + NODE_W;
  const y1 = NODES[from].y + NODE_H / 2;
  const x2 = NODES[to].x;
  const y2 = NODES[to].y + NODE_H / 2;
  if (y1 === y2) return `M${x1} ${y1}H${x2}`;
  const mid = (x1 + x2) / 2;
  const r = 12;
  const down = y2 > y1 ? 1 : -1;
  return `M${x1} ${y1}H${mid - r}Q${mid} ${y1} ${mid} ${y1 + r * down}V${y2 - r * down}Q${mid} ${y2} ${mid + r} ${y2}H${x2}`;
}
