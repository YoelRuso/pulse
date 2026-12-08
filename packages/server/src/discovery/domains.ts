// Dominio de cada recurso (ADR 0011), para la vista «Por dominio». Lógica pura: recibe los nodos y
// sus etiquetas y devuelve los nodos con su `group`. Primero manda la etiqueta del recurso; si no
// la tiene, se hereda el tema de los orígenes que le llegan (la palabra que comparte cada tópico,
// bus o programación con lo que hay detrás) y, si no hay uno solo, la primera palabra del nombre.
import type { GraphEdge, GraphNode } from '@pulse/shared';

/** Claves de etiqueta que dicen el dominio, por orden de preferencia. */
export const DOMAIN_TAG_KEYS = ['pulse:domain', 'domain', 'Domain'] as const;

export type Tags = Readonly<Record<string, string>>;

/** El dominio que dice la etiqueta, si la hay y no está vacía. */
export function domainFromTags(tags: Tags | undefined): string | undefined {
  for (const key of DOMAIN_TAG_KEYS) {
    const value = tags?.[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** Palabras de un nombre: separadas por `-`, `_`, `.` o espacios, en minúsculas. */
export function nameWords(label: string): string[] {
  return label
    .toLowerCase()
    .split(/[-_.\s]+/)
    .filter((w) => w.length > 0);
}

/**
 * La primera palabra que comparten todos los nombres compuestos (`demo-` en la arquitectura de
 * ejemplo), si la hay. Es el nombre del proyecto, no un dominio: se salta. Los nombres de una sola
 * palabra (el bus `default`) no cuentan: no tienen prefijo que compartir. Hacen falta dos.
 */
export function commonPrefix(labels: readonly string[]): string | undefined {
  const words = labels.map(nameWords).filter((w) => w.length > 1);
  if (words.length < 2) return undefined;
  const first = words[0]?.[0];
  return first !== undefined && words.every((w) => w[0] === first) ? first : undefined;
}

/** El dominio que se deduce del nombre: su primera palabra, sin el prefijo común. */
export function domainFromName(label: string, prefix: string | undefined): string | undefined {
  const words = nameWords(label);
  const rest = prefix !== undefined && words[0] === prefix ? words.slice(1) : words;
  return rest[0];
}

/** Palabras que dicen qué es un recurso, no de qué trata: nunca son el tema de un flujo. */
const GENERIC_WORDS = new Set(
  'bucket bus cola consumer dlq event events eventos fifo fn function handler lambda queue rule schedule sns sqs topic worker'.split(
    ' ',
  ),
);

/** Las conexiones entre los nodos dados, en los dos sentidos. Las que salen del conjunto no cuentan. */
function linksOf(nodes: readonly GraphNode[], edges: readonly GraphEdge[]) {
  const ids = new Set(nodes.map((n) => n.id));
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const { source, target } of edges) {
    if (!ids.has(source) || !ids.has(target) || source === target) continue;
    preds.set(target, [...(preds.get(target) ?? []), source]);
    succs.set(source, [...(succs.get(source) ?? []), target]);
  }
  return { preds, succs };
}

/** Lo que hay detrás de un nodo: todo lo que se alcanza siguiendo las conexiones. */
function downstream(id: string, succs: ReadonlyMap<string, string[]>): Set<string> {
  const seen = new Set<string>();
  const pending = [...(succs.get(id) ?? [])];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (seen.has(next) || next === id) continue;
    seen.add(next);
    pending.push(...(succs.get(next) ?? []));
  }
  return seen;
}

/**
 * El tema de cada origen. Un origen es un recurso al que no le escribe nadie (normalmente un
 * tópico, un bus o una programación). Su tema es la palabra de su nombre que más se repite entre él
 * y lo que hay detrás, si está en más de la mitad de esos nombres y al menos en dos. En un empate
 * gana la que ya es el tema de otro origen (`expiracion-reservas` → `reservas`) y, si no, la que
 * va antes en el nombre. No se mira el grupo conectado entero: un consumidor de varios temas lo
 * uniría todo.
 * - Un origen sin tema (el bus `default`) no tapa lo que hay debajo: sus destinos pasan a ser
 *   orígenes, y así hacia abajo hasta dar con un tema.
 * - Un ciclo al que no entra nada desde fuera no tiene recurso sin predecesor: se toma como origen
 *   su primer recurso.
 */
export function originThemes(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  prefix: string | undefined,
): Map<string, string> {
  const { preds, succs } = linksOf(nodes, edges);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const tied = new Map<string, string[]>();
  /** Las palabras de su nombre que pueden ser su tema; vacío si ninguna. */
  const candidates = (origin: GraphNode): string[] => {
    const flow = [origin.id, ...downstream(origin.id, succs)].map((id) =>
      nameWords(byId.get(id)?.label ?? ''),
    );
    const counts = [...new Set(nameWords(origin.label))]
      .filter((word) => word !== prefix && !GENERIC_WORDS.has(word))
      .map((word) => ({ word, count: flow.filter((words) => words.includes(word)).length }))
      .filter(({ count }) => count >= 2 && count * 2 > flow.length);
    const max = Math.max(...counts.map((c) => c.count));
    return counts.filter((c) => c.count === max).map((c) => c.word);
  };
  // Lo que ya cuelga de algún origen, con tema o sin él, y los que ya se han probado como origen
  // (sin esto, un ciclo de recursos sin tema no acabaría nunca).
  const covered = new Set<string>();
  const tried = new Set<string>();
  const visit = (start: string) => {
    const pending = [start];
    for (let id = pending.shift(); id !== undefined; id = pending.shift()) {
      const origin = byId.get(id);
      if (origin === undefined || tried.has(id)) continue;
      tried.add(id);
      covered.add(id);
      for (const below of downstream(id, succs)) covered.add(below);
      const best = candidates(origin);
      if (best.length > 0) tied.set(id, best);
      else pending.push(...(succs.get(id) ?? []));
    }
  };
  for (const node of nodes) if (!preds.has(node.id)) visit(node.id);
  for (const node of nodes) if (!covered.has(node.id)) visit(node.id);
  const clear = new Set([...tied.values()].filter((words) => words.length === 1).flat());
  const themes = new Map<string, string>();
  for (const [id, words] of tied) {
    const theme = words.find((w) => clear.has(w)) ?? words[0];
    if (theme !== undefined) themes.set(id, theme);
  }
  return themes;
}

/**
 * El nombre del proyecto cuando no todos los recursos lo llevan: la primera palabra de dos o más
 * orígenes cuyo tema es otro (`urbanmove-viajes-events`, `urbanmove-reservas-events`…).
 */
function originPrefix(
  nodes: readonly GraphNode[],
  themes: ReadonlyMap<string, string>,
): string | undefined {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    const theme = themes.get(node.id);
    const words = nameWords(node.label);
    const first = words[0];
    if (theme === undefined || words.length < 2 || first === undefined || first === theme) continue;
    counts.set(first, (counts.get(first) ?? 0) + 1);
  }
  const [best] = [...counts].sort(([, a], [, b]) => b - a);
  return best !== undefined && best[1] >= 2 ? best[0] : undefined;
}

/**
 * Pone a cada nodo su dominio. Uno que ya lo trae (un escenario) se respeta. Los nodos sin
 * nombre propio (una app HTTP, un destino de otro servicio) se quedan sin dominio.
 */
export function assignDomains(
  nodes: readonly GraphNode[],
  tags: ReadonlyMap<string, Tags>,
  edges: readonly GraphEdge[] = [],
): GraphNode[] {
  const named = nodes.filter((n) => n.kind !== 'app' && n.kind !== 'other');
  const prefix = commonPrefix(named.map((n) => n.label));
  const origins = originThemes(named, edges, prefix);
  // Cada recurso hereda el tema de los orígenes que le llegan. Si le llegan varios, no es de
  // ninguno: va por su nombre.
  const { succs } = linksOf(named, edges);
  const reached = new Map<string, Set<string>>();
  for (const [id, theme] of origins) {
    for (const n of [id, ...downstream(id, succs)]) {
      reached.set(n, (reached.get(n) ?? new Set()).add(theme));
    }
  }
  const namePrefix = prefix ?? originPrefix(named, origins);
  return nodes.map((node) => {
    if (node.group !== undefined) return node;
    const tagged = domainFromTags(tags.get(node.id));
    if (tagged !== undefined) return { ...node, group: tagged, groupSource: 'tag' };
    if (!named.includes(node)) return node;
    const themes = [...(reached.get(node.id) ?? [])];
    if (themes.length === 1) return { ...node, group: themes[0], groupSource: 'flow' };
    const deduced = domainFromName(node.label, namePrefix);
    return deduced !== undefined ? { ...node, group: deduced, groupSource: 'name' } : node;
  });
}
