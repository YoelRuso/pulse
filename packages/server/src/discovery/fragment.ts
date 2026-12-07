// Lo que aporta cada descubridor: un trozo del grafo. Se unen en `discover.ts`.
import type { GraphEdge, GraphNode } from '@pulse/shared';

export interface Fragment {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** Una conexión descubierta. El id solo depende de sus extremos, para poder unir sin duplicar. */
export function discoveredEdge(source: string, target: string): GraphEdge {
  return { id: `${source} -> ${target}`, source, target, origin: 'discovered' };
}

/**
 * Un servicio que se sabe descubrir. `run` hace las llamadas al SDK y traduce la respuesta; si
 * falla, el resto del descubrimiento sigue y el fallo se anota.
 */
export interface Discoverer {
  service: string;
  run: () => Promise<Fragment>;
}
