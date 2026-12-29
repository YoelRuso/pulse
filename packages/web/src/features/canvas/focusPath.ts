// El camino que se ilumina en «Por eventos» al elegir un recurso (ADR 0019). El vecino directo de un
// servicio es un tópico o una cola, y eso no contesta con quién habla: aquí se sigue por dentro del bus
// hasta el siguiente servicio. Puro.
import type { Graph } from '@pulse/shared';
import type { TracePath } from '../../store/flow.js';
import { edgeKey } from '../../store/trace.js';
import { inBus } from './eventMap.js';

/**
 * De cada recurso, hacia atrás hasta quien le manda los eventos y hacia delante hasta quien los
 * recibe. No se da la vuelta: lo que otros leen del mismo tópico no es su camino. A una DLQ solo se
 * entra desde la propia cola: lo normal es que un mensaje no pase por ella.
 */
export function focusPath(graph: Graph, roots: readonly string[]): TracePath {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const nodes = new Set(roots);
  const edges = new Set<string>();
  const walk = (next: ReadonlyMap<string, readonly string[]>, forward: boolean) => {
    const seen = new Set(roots);
    const pending = [...roots];
    for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
      const isRoot = roots.includes(id);
      for (const other of next.get(id) ?? []) {
        const node = byId.get(other);
        if (forward && !isRoot && node?.dlq) continue;
        nodes.add(other);
        edges.add(forward ? edgeKey(id, other) : edgeKey(other, id));
        if (seen.has(other) || !node || !inBus(node)) continue;
        seen.add(other);
        pending.push(other);
      }
    }
  };
  const after = new Map<string, string[]>();
  const before = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, value: string) =>
    map.set(key, [...(map.get(key) ?? []), value]);
  for (const e of graph.edges) {
    add(after, e.source, e.target);
    add(before, e.target, e.source);
  }
  walk(after, true);
  walk(before, false);
  return { nodes, edges };
}
