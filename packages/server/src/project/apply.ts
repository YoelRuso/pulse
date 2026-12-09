// Lo que `pulse.config.json` cambia en la arquitectura descubierta (ADR 0013). Puro: recibe lo
// descubierto y la configuración, y devuelve lo que se enseña.
import {
  PROJECT_CONFIG_FILE,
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
    const rule = rules.find((r) => r.matches(node));
    return rule ? { ...node, group: rule.group, groupSource: 'config' as const } : node;
  });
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
  if (config.include) result = filterNodes(result, config.include);
  if (config.groups) {
    result = {
      ...result,
      graph: { ...result.graph, nodes: fixGroups(result.graph.nodes, config.groups) },
    };
  }
  return result;
}
