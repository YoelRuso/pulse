// Dominio de cada recurso (ADR 0011), para la vista «Por dominio». Lógica pura: recibe los nodos y
// sus etiquetas y devuelve los nodos con su `group`. Primero manda la etiqueta del recurso; si no
// la tiene, se deduce del tema de su flujo (la palabra que comparten los recursos conectados) y,
// si no hay ninguno claro, de la primera palabra de su nombre.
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
  'bucket bus cola consumer dlq event events eventos fifo fn function lambda queue rule sns sqs topic worker'.split(
    ' ',
  ),
);

/** Los grupos de nodos unidos por conexiones, sin mirar su sentido. */
export function flows(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): GraphNode[][] {
  const parent = new Map(nodes.map((n) => [n.id, n.id]));
  const root = (id: string): string => {
    const up = parent.get(id) ?? id;
    return up === id ? id : root(up);
  };
  for (const { source, target } of edges) {
    if (parent.has(source) && parent.has(target)) parent.set(root(source), root(target));
  }
  const groups = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    const key = root(node.id);
    groups.set(key, [...(groups.get(key) ?? []), node]);
  }
  return [...groups.values()];
}

/**
 * El tema de un flujo: la palabra que está en más nombres, siempre que sea en más de la mitad (y
 * al menos en dos). En un empate gana la que va antes en los nombres.
 */
export function flowTheme(
  labels: readonly string[],
  prefix: string | undefined,
): string | undefined {
  const seen = new Map<string, { count: number; position: number }>();
  for (const label of labels) {
    const words = nameWords(label);
    for (const word of new Set(words)) {
      if (word === prefix || GENERIC_WORDS.has(word)) continue;
      const prev = seen.get(word) ?? { count: 0, position: 0 };
      seen.set(word, { count: prev.count + 1, position: prev.position + words.indexOf(word) });
    }
  }
  const [best] = [...seen].sort(
    ([, a], [, b]) => b.count - a.count || a.position / a.count - b.position / b.count,
  );
  if (best === undefined) return undefined;
  const [word, { count }] = best;
  return count >= 2 && count * 2 > labels.length ? word : undefined;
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
  const themes = new Map<string, string>();
  for (const flow of flows(named, edges)) {
    const theme = flowTheme(
      flow.map((n) => n.label),
      prefix,
    );
    if (theme !== undefined) for (const n of flow) themes.set(n.id, theme);
  }
  return nodes.map((node) => {
    if (node.group !== undefined) return node;
    const tagged = domainFromTags(tags.get(node.id));
    if (tagged !== undefined) return { ...node, group: tagged, groupSource: 'tag' };
    if (!named.includes(node)) return node;
    const theme = themes.get(node.id);
    if (theme !== undefined) return { ...node, group: theme, groupSource: 'flow' };
    const deduced = domainFromName(node.label, prefix);
    return deduced !== undefined ? { ...node, group: deduced, groupSource: 'name' } : node;
  });
}
