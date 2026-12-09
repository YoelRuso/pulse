// El proyecto observado y su `pulse.config.json` (ADR 0013). El backend no busca el fichero: se lo
// da quien sabe dónde está el proyecto. La app de escritorio lo lee en su proceso principal, dentro
// de la carpeta elegida, y `pnpm dev` lo lee de la carpeta de `PULSE_PROJECT`.
import {
  parseProjectConfig,
  PROJECT_CONFIG_FILE,
  type Connection,
  type ProjectConfig,
} from '@pulse/shared';
import { parseLocalEndpoint, parseLocalUrl } from '../config.js';

export interface ProjectLoad {
  /** El nombre del fichero o, si no lo trae, el de la carpeta. */
  name: string;
  /** La configuración, si hay un fichero válido. */
  config: ProjectConfig | null;
  /** Por qué no se ha podido usar el fichero. */
  issue?: string;
}

/**
 * De lo leído a lo que usa el backend. `text` es `null` si el proyecto no tiene fichero: entonces
 * Pulse funciona como siempre. Un fichero que no vale se ignora entero, con un aviso: aplicar solo
 * una parte enseñaría una arquitectura que nadie ha pedido.
 */
export function loadProject(folderName: string, text: string | null): ProjectLoad {
  if (text === null) return { name: folderName, config: null };
  const parsed = parseProjectConfig(text);
  if (!parsed.ok) return { name: folderName, config: null, issue: parsed.error };
  const { config } = parsed;
  if (config.endpoint !== undefined) {
    try {
      // Principio 1: la misma puerta que el resto. Un fichero no apunta Pulse a AWS real.
      config.endpoint = parseLocalEndpoint(config.endpoint);
    } catch (error) {
      const issue = `${PROJECT_CONFIG_FILE} (endpoint): ${(error as Error).message}`;
      return { name: folderName, config: null, issue };
    }
  }
  for (const [index, node] of (config.extraNodes ?? []).entries()) {
    if (node.health === undefined) continue;
    try {
      // El backend llamará a esta URL cada pocos segundos: solo a algo de este equipo.
      node.health = parseLocalUrl(node.health);
    } catch (error) {
      const issue = `${PROJECT_CONFIG_FILE} (extraNodes.${index}.health): ${(error as Error).message}`;
      return { name: folderName, config: null, issue };
    }
  }
  return { name: config.name ?? folderName, config };
}

/** La conexión que pide el fichero. Lo que no dice lo completa `base`, la de arranque. */
export function projectConnection(
  config: ProjectConfig | null | undefined,
  base: Connection,
): Connection | undefined {
  if (!config || (config.endpoint === undefined && config.region === undefined)) return undefined;
  return { endpoint: config.endpoint ?? base.endpoint, region: config.region ?? base.region };
}

type Listener = (next: ProjectLoad | null, previous: ProjectLoad | null) => void;

/** El proyecto actual. Lo cambia el escritorio al abrir otra carpeta o al pulsar Recargar. */
export class ProjectState {
  #current: ProjectLoad | null;
  readonly #listeners = new Set<Listener>();

  constructor(initial: ProjectLoad | null = null) {
    this.#current = initial;
  }

  get(): ProjectLoad | null {
    return this.#current;
  }

  set(next: ProjectLoad | null): void {
    const previous = this.#current;
    this.#current = next;
    for (const listener of this.#listeners) listener(next, previous);
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
