// Lectura de `pulse.config.json` para `pnpm dev`, con la carpeta de `PULSE_PROJECT` (ADR 0013).
// La app de escritorio no pasa por aquí: lee el fichero con las guardas de su proceso principal.
import { MAX_PROJECT_CONFIG_BYTES, PROJECT_CONFIG_FILE } from '@pulse/shared';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { loadProject, type ProjectLoad } from './state.js';

export async function readProjectFolder(folder: string): Promise<ProjectLoad> {
  const root = path.resolve(folder);
  const name = path.basename(root);
  const file = path.join(root, PROJECT_CONFIG_FILE);
  try {
    const info = await stat(file);
    if (!info.isFile()) return loadProject(name, null);
    if (info.size > MAX_PROJECT_CONFIG_BYTES) {
      return { name, config: null, issue: `${PROJECT_CONFIG_FILE} pasa de 64 KiB` };
    }
    return loadProject(name, await readFile(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return loadProject(name, null);
    return { name, config: null, issue: `No se pudo leer ${PROJECT_CONFIG_FILE}` };
  }
}
