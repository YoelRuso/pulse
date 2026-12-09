// Lectura de `pulse.config.json` del proyecto abierto (ADR 0013). Pasa por `ProjectAccess`, así
// que tiene las mismas guardas que el resto del disco: dentro de la carpeta elegida y solo leer.
// Lo leído va al backend, que corre en este mismo proceso; la ventana nunca ve el fichero por aquí.
import { loadProject, type ProjectLoad } from '@pulse/server';
import { MAX_PROJECT_CONFIG_BYTES, messageBytes, PROJECT_CONFIG_FILE } from '@pulse/shared';
import type { ProjectAccess } from './access.js';

export async function readProjectConfig(project: ProjectAccess): Promise<ProjectLoad> {
  const name = project.name;
  const unreadable = (why: string): ProjectLoad => ({
    name,
    config: null,
    issue: `No se pudo leer ${PROJECT_CONFIG_FILE}: ${why}`,
  });
  let content;
  try {
    content = await project.read(PROJECT_CONFIG_FILE);
  } catch (error) {
    // Sin fichero, Pulse funciona como siempre.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return loadProject(name, null);
    // Un enlace que sale de la carpeta, un permiso… La causa exacta lleva rutas: no se cuenta.
    return unreadable('no se puede abrir');
  }
  if (content.kind !== 'text') return unreadable('no es un fichero de texto');
  if (messageBytes(content.content) > MAX_PROJECT_CONFIG_BYTES) return unreadable('pasa de 64 KiB');
  return loadProject(name, content.content);
}
