// Lectura de `pulse.config.json` del proyecto abierto (ADR 0013). Pasa por `ProjectAccess`, así
// que tiene las mismas guardas que el resto del disco: dentro de la carpeta elegida y solo leer.
// Lo leído va al backend, que corre en este mismo proceso.
//
// Sin fichero en el proyecto se usa la configuración que guardó el asistente en Pulse, si la hay
// (ADR 0014). El fichero del proyecto siempre manda, aunque tenga errores: así no hay dos verdades.
import { loadProject, type ProjectLoad } from '@pulse/server';
import {
  MAX_PROJECT_CONFIG_BYTES,
  messageBytes,
  PROJECT_CONFIG_FILE,
  type ConfigSource,
  type ProjectConfig,
} from '@pulse/shared';
import type { ProjectAccess } from './access.js';

export type SourcedLoad = ProjectLoad & { source: ConfigSource | null };

export async function readProjectConfig(
  project: ProjectAccess,
  stored: ProjectConfig | null = null,
): Promise<SourcedLoad> {
  const name = project.name;
  const unreadable = (why: string): SourcedLoad => ({
    name,
    config: null,
    issue: `No se pudo leer ${PROJECT_CONFIG_FILE}: ${why}`,
    source: 'project',
  });
  let content;
  try {
    content = await project.read(PROJECT_CONFIG_FILE);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      // La guardada pasa por la misma validación (endpoint local incluido) que un fichero.
      if (stored) return { ...loadProject(name, JSON.stringify(stored)), source: 'pulse' };
      // Sin ninguna, Pulse funciona como siempre.
      return { ...loadProject(name, null), source: null };
    }
    // Un enlace que sale de la carpeta, un permiso… La causa exacta lleva rutas: no se cuenta.
    return unreadable('no se puede abrir');
  }
  if (content.kind !== 'text') return unreadable('no es un fichero de texto');
  if (messageBytes(content.content) > MAX_PROJECT_CONFIG_BYTES) return unreadable('pasa de 64 KiB');
  return { ...loadProject(name, content.content), source: 'project' };
}
