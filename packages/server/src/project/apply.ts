// Lo que `pulse.config.json` cambia en la arquitectura descubierta (ADR 0013). Puro: recibe lo
// descubierto y la configuración, y devuelve lo que se enseña.
import {
  extraNodeId,
  PROJECT_CONFIG_FILE,
  type DiscoveryIssue,
  type ExtraNode,
  type GraphEdge,
  type GraphNode,
  type ProjectConfig,
  type Topology,
} from '@pulse/shared';
import type { ProjectLoad } from './state.js';

/** `reservas-*` como expresión regular, sin distinguir mayúsculas. Solo `*` es especial. */
function toRegExp(pattern: string): RegExp {
  const body = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}$`, 'i');
}

/** Encaja con el nombre del recurso o con su identificador (el ARN). */
export function matcher(patterns: readonly string[]): (node: GraphNode) => boolean {
  const regexps = patterns.map(toRegExp);
  return (node) => regexps.some((r) => r.test(node.label) || r.test(node.id));
}

/** Solo lo que encaja con `include`, y las conexiones que quedan entre ello. */
function filterNodes(topology: Topology, include: readonly string[]): Topology {
  const keep = matcher(include);
  const nodes = topology.graph.nodes.filter(keep);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = topology.graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
  return { ...topology, graph: { nodes, edges } };
}

/** El dominio fijado a mano gana a todo lo demás. Si encaja con varios, el primero del fichero. */
function fixGroups(nodes: readonly GraphNode[], groups: ProjectConfig['groups']): GraphNode[] {
  const rules = Object.entries(groups ?? {}).map(([group, patterns]) => ({
    group,
    matches: matcher(patterns),
  }));
  return nodes.map((node) => {
    // Un nodo propio con su `group` ya lo trae fijado.
    if (node.groupSource === 'config') return node;
    const rule = rules.find((r) => r.matches(node));
    return rule ? { ...node, group: rule.group, groupSource: 'config' as const } : node;
  });
}

/** Un servicio propio como nodo del grafo. Su URL de salud va en `resource`. */
export function extraGraphNode(node: ExtraNode): GraphNode {
  return {
    id: extraNodeId(node.id),
    kind: node.kind ?? 'container',
    label: node.label ?? node.id,
    ...(node.health !== undefined ? { resource: node.health } : {}),
    ...(node.group !== undefined ? { group: node.group, groupSource: 'config' as const } : {}),
  };
}

/**
 * El nodo al que se refiere un extremo de `extraEdges`: un id de `extraNodes`, el id de un recurso
 * (su ARN) o su nombre, en ese orden. Un nombre que llevan dos recursos no vale: sería adivinar.
 */
function resolveRef(ref: string, nodes: readonly GraphNode[], extras: ReadonlySet<string>) {
  if (extras.has(ref)) return extraNodeId(ref);
  if (nodes.some((n) => n.id === ref)) return ref;
  const named = nodes.filter((n) => n.label === ref);
  return named.length === 1 ? named[0]!.id : undefined;
}

/** Añade los nodos y conexiones propios. Una conexión que no se puede resolver es un aviso. */
function addExtras(topology: Topology, config: ProjectConfig): Topology {
  const extras = config.extraNodes ?? [];
  const nodes = [...topology.graph.nodes, ...extras.map(extraGraphNode)];
  const ids = new Set(extras.map((n) => n.id));
  const edges: GraphEdge[] = [...topology.graph.edges];
  const issues: DiscoveryIssue[] = [];
  const seen = new Set(
    edges.map(
      (e) => `${e.source}
${e.target}`,
    ),
  );
  for (const [index, edge] of (config.extraEdges ?? []).entries()) {
    const source = resolveRef(edge.source, nodes, ids);
    const target = resolveRef(edge.target, nodes, ids);
    if (source === undefined || target === undefined) {
      const missing = source === undefined ? edge.source : edge.target;
      issues.push({
        service: PROJECT_CONFIG_FILE,
        message: `extraEdges.${index}: no hay ningún recurso «${missing}» (o hay varios con ese nombre)`,
      });
      continue;
    }
    // La misma conexión descubierta, o repetida en el fichero, se pinta una vez.
    const key = `${source}
${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ id: `configured:${source}->${target}`, source, target, origin: 'configured' });
  }
  return { ...topology, graph: { nodes, edges }, issues: [...topology.issues, ...issues] };
}

export function applyProject(topology: Topology, project: ProjectLoad | null): Topology {
  if (!project) return topology;
  let result = topology;
  if (project.issue !== undefined) {
    const issue = { service: PROJECT_CONFIG_FILE, message: project.issue };
    result = { ...result, issues: [...result.issues, issue] };
  }
  const config = project.config;
  if (!config) return result;
  // Lo propio se añade después del filtro: `include` es para lo descubierto.
  if (config.include) result = filterNodes(result, config.include);
  if (config.extraNodes || config.extraEdges) result = addExtras(result, config);
  if (config.groups) {
    result = {
      ...result,
      graph: { ...result.graph, nodes: fixGroups(result.graph.nodes, config.groups) },
    };
  }
  return result;
}
