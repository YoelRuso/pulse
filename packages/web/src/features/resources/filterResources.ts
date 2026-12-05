// Lista de recursos para el panel lateral: agrupados por tipo y filtrados por el buscador.
import type { GraphNode, NodeKind } from '@pulse/shared';
import { KIND_STYLES } from '../canvas/nodeKinds.js';

export interface ResourceGroup {
  kind: NodeKind;
  name: string;
  nodes: GraphNode[];
}

/** Sin mayúsculas ni tildes, para que «cola» encuentre «Cola» y «tramite» encuentre «trámite». */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

/**
 * Agrupa por tipo, en el orden de `KIND_STYLES`, y ordena por nombre dentro de cada grupo.
 * La búsqueda mira el nombre, el subtítulo, el identificador del recurso y el tipo.
 */
export function filterResources(nodes: readonly GraphNode[], query: string): ResourceGroup[] {
  const q = normalize(query.trim());
  const matches = (n: GraphNode) =>
    q === '' ||
    [n.label, n.subtitle ?? '', n.resource ?? '', KIND_STYLES[n.kind].name].some((field) =>
      normalize(field).includes(q),
    );

  return (Object.keys(KIND_STYLES) as NodeKind[])
    .map((kind) => ({
      kind,
      name: KIND_STYLES[kind].name,
      nodes: nodes
        .filter((n) => n.kind === kind && matches(n))
        .sort((a, b) => a.label.localeCompare(b.label, 'es')),
    }))
    .filter((g) => g.nodes.length > 0);
}
