// Cajas plegadas (ADR 0015): una caja de «Por servicio» o «Por dominio» se puede plegar en una
// tarjeta. Sus recursos dejan de verse, las conexiones que salen o entran de ella salen o entran
// de la tarjeta, y las que van entre las mismas dos tarjetas (o recursos) se juntan en una con su
// número. Las de dentro de una caja plegada no se ven. Puro.
import type { Graph, GraphNode, NodeKind } from '@pulse/shared';
import { edgeKey } from '../../store/trace.js';
import { BUS_ID } from './eventMap.js';
import type { LayoutMode } from './layoutModes.js';

/** Una conexión del lienzo: una real o varias juntas. */
export interface VisibleEdge {
  /** El de la conexión real si es una sola y no toca ninguna caja plegada; si no, uno nuevo. */
  id: string;
  source: string;
  target: string;
  /** Las conexiones reales que lleva, para saber si la recorre un mensaje (`edgeKey`). */
  keys: string[];
  /** Cuántas conexiones reales lleva. */
  count: number;
  /** Todas vienen de `pulse.config.json`: se pinta discontinua. */
  configured: boolean;
}

export interface FoldedView {
  /** Los recursos que no se ven, con la caja plegada que los contiene. */
  hidden: Map<string, string>;
  edges: VisibleEdge[];
}

/** Las cajas exteriores (no las subcajas), en el orden en que aparecen. */
export function outerBoxes(members: ReadonlyMap<string, readonly string[]>): string[] {
  return [
    ...new Set([...members.values()].map((chain) => chain[0]).filter((b) => b !== undefined)),
  ];
}

/** Cuántos recursos tiene cada caja exterior. */
function sizes(members: ReadonlyMap<string, readonly string[]>): Map<string, number> {
  const out = new Map<string, number>();
  for (const chain of members.values()) {
    const box = chain[0];
    if (box) out.set(box, (out.get(box) ?? 0) + 1);
  }
  return out;
}

/**
 * Las cajas plegadas. `stored` es lo que el usuario dejó plegado en esta forma; sin nada guardado,
 * «Por servicio» empieza con todo plegado: primero el mapa de servicios. Lo guardado que ya no
 * existe se ignora. En «Por eventos» lo único que se pliega es el bus, y empieza plegado.
 */
export function foldedBoxes(
  stored: readonly string[] | undefined,
  members: ReadonlyMap<string, readonly string[]>,
  mode: LayoutMode | null,
): Set<string> {
  const boxes = sizes(members);
  if (mode === 'events') {
    const folded = stored === undefined || stored.includes(BUS_ID);
    return new Set(folded && boxes.has(BUS_ID) ? [BUS_ID] : []);
  }
  if (stored === undefined) {
    if (mode !== 'service') return new Set();
    return new Set(boxes.keys());
  }
  return new Set(stored.filter((b) => boxes.has(b)));
}

/** Prefijo de las conexiones que juntan varias, o que salen o entran de una caja plegada. */
export const FOLDED_EDGE = 'fold:';
/** Id de la conexión entre dos extremos cuando alguno es una caja plegada. */
export const foldedEdgeId = (source: string, target: string) =>
  FOLDED_EDGE + JSON.stringify([source, target]);

/** Las conexiones que se ven con estas cajas plegadas, y qué recursos quedan ocultos. */
export function foldGraph(
  graph: Graph,
  members: ReadonlyMap<string, readonly string[]>,
  folded: ReadonlySet<string>,
): FoldedView {
  const hidden = new Map<string, string>();
  for (const [id, chain] of members) {
    const box = chain[0];
    if (box && folded.has(box)) hidden.set(id, box);
  }
  const ids = new Set(graph.nodes.map((n) => n.id));
  const grouped = new Map<string, { source: string; target: string; real: Graph['edges'] }>();
  for (const e of graph.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) continue;
    const source = hidden.get(e.source) ?? e.source;
    const target = hidden.get(e.target) ?? e.target;
    // Dentro de una caja plegada: no se ve.
    if (source === target && source !== e.source) continue;
    const key = JSON.stringify([source, target]);
    const group = grouped.get(key) ?? { source, target, real: [] };
    group.real.push(e);
    grouped.set(key, group);
  }
  const edges = [...grouped.values()].map(({ source, target, real }): VisibleEdge => {
    const only = real.length === 1 ? real[0] : undefined;
    const untouched = only && only.source === source && only.target === target;
    return {
      id: untouched ? only.id : foldedEdgeId(source, target),
      source,
      target,
      keys: real.map((e) => edgeKey(e.source, e.target)),
      count: real.length,
      configured: real.every((e) => e.origin === 'configured'),
    };
  });
  return { hidden, edges };
}

/** Cómo se nombra cada tipo en el resumen de una caja plegada, en singular y plural. */
const NAMES: Partial<Record<NodeKind, [string, string]>> = {
  app: ['servicio', 'servicios'],
  container: ['servicio', 'servicios'],
  apigateway: ['API Gateway', 'API Gateways'],
  statemachine: ['máquina de estados', 'máquinas de estados'],
  lambda: ['Lambda', 'Lambdas'],
  topic: ['tópico', 'tópicos'],
  eventbus: ['bus', 'buses'],
  queue: ['cola', 'colas'],
  schedule: ['programación', 'programaciones'],
  bucket: ['bucket', 'buckets'],
  stream: ['flujo', 'flujos'],
  table: ['tabla', 'tablas'],
};

const ORDER: NodeKind[] = [
  'app',
  'container',
  'apigateway',
  'schedule',
  'lambda',
  'statemachine',
  'topic',
  'eventbus',
  'stream',
  'queue',
  'bucket',
  'table',
  'other',
];

/** Los recursos de un mismo tipo que hay en una caja plegada. Las DLQ van aparte de las colas. */
export interface KindGroup {
  kind: NodeKind;
  dlq: boolean;
  count: number;
}

const groupNames = (g: KindGroup): [string, string] =>
  g.dlq ? ['DLQ', 'DLQ'] : (NAMES[g.kind] ?? ['recurso', 'recursos']);

/** «3 colas», «1 DLQ». */
export function groupText(g: KindGroup): string {
  return `${g.count} ${groupNames(g)[g.count === 1 ? 0 : 1]}`;
}

/** Qué hay en una caja, por tipo y en el orden del recorrido: quien origina, lo que publica, las
 * colas y al final las DLQ. */
export function boxKinds(nodes: readonly GraphNode[]): KindGroup[] {
  const groups = new Map<string, KindGroup>();
  for (const n of nodes) {
    const dlq = n.kind === 'queue' && n.dlq === true;
    const key = dlq ? 'dlq' : n.kind;
    const group = groups.get(key) ?? { kind: n.kind, dlq, count: 0 };
    group.count++;
    groups.set(key, group);
  }
  const order = (g: KindGroup) => (g.dlq ? ORDER.length : ORDER.indexOf(g.kind));
  return [...groups.values()].sort((a, b) => order(a) - order(b));
}

/**
 * Los tipos que caben en una caja plegada, con sitio para `max` iconos, y los que se quedan fuera,
 * que se juntan en un «+2». La DLQ nunca se queda fuera: es la que avisa.
 */
export function fitKinds(
  groups: readonly KindGroup[],
  max: number,
): { shown: KindGroup[]; rest: KindGroup[] } {
  if (groups.length <= max) return { shown: [...groups], rest: [] };
  const dlq = groups.filter((g) => g.dlq);
  const others = groups.filter((g) => !g.dlq);
  // Un sitio es para el «+2».
  const room = max - 1 - dlq.length;
  return { shown: [...others.slice(0, room), ...dlq], rest: others.slice(room) };
}

/** Resumen de lo que hay en una caja plegada: «3 colas · 1 Lambda · 3 DLQ». */
export function boxSummary(groups: readonly KindGroup[]): string {
  // Varios tipos se llaman igual (aplicación y contenedor son «servicio»): se cuentan juntos.
  const named = new Map<string, KindGroup>();
  for (const g of groups) {
    const [name] = groupNames(g);
    const same = named.get(name);
    named.set(name, same ? { ...same, count: same.count + g.count } : g);
  }
  return [...named.values()].map(groupText).join(' · ');
}
