// Dominio de cada recurso (ADR 0011), para la vista «Por dominio». Lógica pura: recibe los nodos y
// sus etiquetas y devuelve los nodos con su `group`. Primero manda la etiqueta del recurso; si no
// la tiene, se deduce de la primera palabra de su nombre.
import type { GraphNode } from '@pulse/shared';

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

/**
 * Pone a cada nodo su dominio. Uno que ya lo trae (un escenario) se respeta. Los nodos sin
 * nombre propio (una app HTTP, un destino de otro servicio) se quedan sin dominio.
 */
export function assignDomains(
  nodes: readonly GraphNode[],
  tags: ReadonlyMap<string, Tags>,
): GraphNode[] {
  const named = nodes.filter((n) => n.kind !== 'app' && n.kind !== 'other');
  const prefix = commonPrefix(named.map((n) => n.label));
  return nodes.map((node) => {
    if (node.group !== undefined) return node;
    const tagged = domainFromTags(tags.get(node.id));
    if (tagged !== undefined) return { ...node, group: tagged, groupSource: 'tag' };
    if (!named.includes(node)) return node;
    const deduced = domainFromName(node.label, prefix);
    return deduced !== undefined ? { ...node, group: deduced, groupSource: 'name' } : node;
  });
}
