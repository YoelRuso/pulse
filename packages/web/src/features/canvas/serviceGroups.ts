// Reparto de la vista «Por servicio» (ADR 0015): cada recurso va a la caja de un dueño y, dentro,
// a una subcaja según lo que es para él. Los dueños son los servicios propios (`extraNodes`) y las
// Lambdas que no son de ningún servicio. Puro: recibe el grafo y no sabe de posiciones.
//
// Las reglas, en orden (las conexiones van en el sentido del mensaje):
// - una Lambda cuyo nombre lleva el de un servicio es de ese servicio;
// - una cola es de quien la lee; si no se sabe, del dueño cuyo nombre empieza la suya; si no hay
//   ninguno, de un servicio deducido de esa primera palabra (`disponibilidad-reservas-queue` es
//   de «Disponibilidad»), salvo que sea el tema del tópico que la alimenta;
// - una DLQ es del dueño de la cola de la que sale;
// - un tópico o un bus es de quien publica en él;
// - una programación o un bucket, del dueño al que llama;
// - lo que queda va a una caja por su dominio de siempre (`group`), como en «Por dominio».
import type { Graph, GraphNode } from '@pulse/shared';

/** Subcajas de una caja, en el orden en que se pintan de izquierda a derecha. */
export const SECTIONS = ['triggers', 'service', 'publishes', 'queues', 'dlq', 'other'] as const;
export type Section = (typeof SECTIONS)[number];

/** Por qué un recurso está en esa caja: se cuenta en el detalle del recurso. */
export type PlacementReason =
  | 'owner' // es el servicio o la Lambda dueña
  | 'name' // su nombre lleva el del dueño
  | 'reads' // el dueño la lee
  | 'dlq' // es la DLQ de una cola del dueño
  | 'publishes' // el dueño publica en él
  | 'calls' // llama al dueño (programación, notificación)
  | 'domain'; // sin dueño: su dominio

export interface ServiceBox {
  id: string;
  label: string;
  /** El nodo dueño; `null` en las cajas por dominio y en las de un servicio deducido. */
  ownerId: string | null;
  /** Servicio deducido del nombre de sus colas: no está configurado y no tiene nodo. */
  inferred: boolean;
}

export interface Placement {
  box: string;
  section: Section;
  reason: PlacementReason;
}

export interface ServiceLayout {
  boxes: ServiceBox[];
  placement: Map<string, Placement>;
}

/** Nombre de la caja de los recursos sin `group`. */
export const NO_DOMAIN = 'Sin dominio';

/** Palabras que no distinguen a un servicio de otro. */
const GENERIC = new Set([
  'service',
  'servicio',
  'api',
  'app',
  'web',
  'server',
  'worker',
  'handler',
  'function',
  'lambda',
  'queue',
  'cola',
  'topic',
  'events',
  'event',
  'dlq',
  'main',
  'core',
  // Palabras de enlace de los nombres en español.
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'en',
  'y',
]);

const words = (label: string) =>
  label
    .toLowerCase()
    .split(/[^a-z0-9áéíóúñü]+/)
    .filter((w) => w.length > 1 && !GENERIC.has(w));

/** La misma palabra, tolerando el plural: `reserva` y `reservas`. */
const sameWord = (a: string, b: string) =>
  a === b || a.replace(/e?s$/, '') === b.replace(/e?s$/, '');

/** La subcaja de un recurso según su tipo. */
export function sectionOf(node: GraphNode): Section {
  if (node.kind === 'container' || node.kind === 'app' || node.kind === 'lambda') return 'service';
  if (node.kind === 'topic' || node.kind === 'eventbus' || node.kind === 'stream')
    return 'publishes';
  if (node.kind === 'queue') return node.dlq ? 'dlq' : 'queues';
  // Lo que dispara al servicio va delante de él.
  if (node.kind === 'schedule') return 'triggers';
  return 'other';
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const isService = (n: GraphNode) => n.kind === 'container' || n.kind === 'app';

export function serviceGroups(graph: Graph): ServiceLayout {
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const { source, target } of graph.edges) {
    if (source === target) continue;
    succs.set(source, [...(succs.get(source) ?? []), target]);
    preds.set(target, [...(preds.get(target) ?? []), source]);
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const boxes: ServiceBox[] = [];
  const placement = new Map<string, Placement>();
  /** Caja de cada dueño, por el id de su nodo. */
  const ownerBox = new Map<string, string>();

  const addOwner = (node: GraphNode) => {
    const id = `svc:${node.id}`;
    boxes.push({ id, label: node.label, ownerId: node.id, inferred: false });
    ownerBox.set(node.id, id);
    placement.set(node.id, { box: id, section: 'service', reason: 'owner' });
  };
  const place = (node: GraphNode, box: string, reason: PlacementReason) =>
    placement.set(node.id, { box, section: sectionOf(node), reason });
  /** La caja de dueño en la que ya está un nodo, si está en alguna. */
  const boxOfNode = (id: string) => {
    const p = placement.get(id);
    return p && p.reason !== 'domain' ? p.box : undefined;
  };

  // 1. Los servicios propios son dueños.
  const services = graph.nodes.filter(isService);
  for (const s of services) addOwner(s);
  const serviceWords = services.map((s) => ({ box: ownerBox.get(s.id)!, words: words(s.label) }));
  /**
   * El servicio cuyo nombre aparece en `label`: el que comparte más palabras. Si dos empatan no
   * se elige ninguno: mejor una caja propia que una caja equivocada.
   */
  const serviceByName = (label: string, firstOnly: boolean) => {
    const own = words(label);
    const candidates = firstOnly ? own.slice(0, 1) : own;
    const scored = serviceWords
      .map((s) => ({
        box: s.box,
        score: s.words.filter((w) => candidates.some((c) => sameWord(w, c))).length,
      }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score);
    if (scored.length === 0 || scored[1]?.score === scored[0]!.score) return undefined;
    return scored[0]!.box;
  };

  /**
   * Un servicio que no está configurado, deducido de la primera palabra de la cola. No vale si esa
   * palabra está en el nombre de quien la alimenta: en `urbanmove-pedidos-queue`, suscrita a
   * `urbanmove-pedidos-events`, es el tema o el proyecto, no quien la lee.
   */
  const inferred = new Map<string, string>();
  const inferredOwner = (queue: GraphNode): string | undefined => {
    const first = words(queue.label)[0];
    if (!first) return undefined;
    const feeders = (preds.get(queue.id) ?? []).flatMap((id) => words(byId.get(id)?.label ?? ''));
    if (feeders.some((w) => sameWord(w, first))) return undefined;
    const key = first.replace(/e?s$/, '');
    let box = inferred.get(key);
    if (!box) {
      box = `svc:~${key}`;
      inferred.set(key, box);
      boxes.push({ id: box, label: capitalize(first), ownerId: null, inferred: true });
    }
    return box;
  };

  // 2. Las Lambdas: de un servicio si lo nombran; si no, dueñas de su propia caja.
  for (const n of graph.nodes) {
    if (n.kind !== 'lambda') continue;
    const box = serviceByName(n.label, false);
    if (box) place(n, box, 'name');
    else addOwner(n);
  }

  // 3. Las colas (no DLQ): de quien las lee, o por su nombre.
  for (const n of graph.nodes) {
    if (n.kind !== 'queue' || n.dlq) continue;
    const reader = (succs.get(n.id) ?? []).map(boxOfNode).find((b) => b !== undefined);
    if (reader) place(n, reader, 'reads');
    else {
      const named = serviceByName(n.label, true) ?? inferredOwner(n);
      if (named) place(n, named, 'name');
    }
  }

  // Una Lambda que se quedó sola y nombra a un servicio deducido va con él, con lo que lee.
  for (const box of [...boxes]) {
    const lambda = box.ownerId === null ? undefined : byId.get(box.ownerId);
    if (lambda?.kind !== 'lambda') continue;
    const matches = [
      ...new Set(words(lambda.label).map((w) => inferred.get(w.replace(/e?s$/, '')))),
    ];
    const target = matches.filter((m) => m !== undefined);
    if (target.length !== 1) continue;
    for (const [id, p] of placement) {
      if (p.box === box.id)
        placement.set(id, { ...p, box: target[0]!, reason: id === lambda.id ? 'name' : p.reason });
    }
    boxes.splice(boxes.indexOf(box), 1);
  }

  // 4. Las DLQ: con la cola de la que salen.
  for (const n of graph.nodes) {
    if (n.kind !== 'queue' || !n.dlq) continue;
    const source = (preds.get(n.id) ?? []).map(boxOfNode).find((b) => b !== undefined);
    if (source) place(n, source, 'dlq');
  }

  // 5. Tópicos, buses y flujos: de quien publica en ellos.
  for (const n of graph.nodes) {
    if (sectionOf(n) !== 'publishes') continue;
    const publisher = (preds.get(n.id) ?? [])
      .filter((id) => sectionOf(byId.get(id)!) === 'service')
      .map(boxOfNode)
      .find((b) => b !== undefined);
    if (publisher) place(n, publisher, 'publishes');
  }

  // 6. Lo demás (programaciones, buckets…): con el dueño al que llama.
  for (const n of graph.nodes) {
    const section = sectionOf(n);
    if (placement.has(n.id) || (section !== 'other' && section !== 'triggers')) continue;
    const called = (succs.get(n.id) ?? []).map(boxOfNode).find((b) => b !== undefined);
    if (called) place(n, called, 'calls');
  }

  // 7. Sin dueño: una caja por su dominio. Si el dominio se llama como un servicio deducido, va
  // con él: el tópico de «reservas» es del servicio que se deduce de las colas `reservas-*`.
  const domainBoxes = new Map<string, string>();
  for (const n of graph.nodes) {
    if (placement.has(n.id)) continue;
    const domain = n.group?.trim() || NO_DOMAIN;
    const service = inferred.get(domain.toLowerCase().replace(/e?s$/, ''));
    if (service) {
      place(n, service, 'name');
      continue;
    }
    let box = domainBoxes.get(domain);
    if (!box) {
      box = `grp:${domain}`;
      domainBoxes.set(domain, box);
      boxes.push({ id: box, label: domain, ownerId: null, inferred: false });
    }
    place(n, box, 'domain');
  }

  return { boxes, placement };
}

/** Id de una subcaja en el lienzo. */
export const sectionBoxId = (box: string, section: Section) => `${box}#${section}`;

/** Los recursos de una caja. */
export function boxMembers(layout: ServiceLayout, box: string): string[] {
  return [...layout.placement].filter(([, p]) => p.box === box).map(([id]) => id);
}
