// Configuración de un proyecto guardada en Pulse, no en su carpeta (ADR 0014). La crea el asistente
// a partir del análisis y vive en la carpeta de datos de la app, un fichero por proyecto. Si el
// proyecto tiene su propio `pulse.config.json`, manda ese. El usuario puede exportarla a la carpeta:
// es la única escritura en el proyecto observado, y solo de ese fichero.
import { PROJECT_CONFIG_FILE, ProjectConfig } from '@pulse/shared';
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ProjectAccess } from './access.js';
import { recentId } from './recent.js';

export class StoredConfigs {
  constructor(private readonly dir: string) {}

  private fileFor(root: string): string {
    return path.join(this.dir, `${recentId(root)}.json`);
  }

  /** La configuración guardada del proyecto; `null` si no hay o no es válida. */
  async read(root: string): Promise<ProjectConfig | null> {
    try {
      const parsed = ProjectConfig.safeParse(
        JSON.parse(await readFile(this.fileFor(root), 'utf8')),
      );
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async write(root: string, config: ProjectConfig): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.fileFor(root), JSON.stringify(config, null, 2), 'utf8');
  }

  async remove(root: string): Promise<void> {
    await rm(this.fileFor(root), { force: true });
  }
}

/** El texto del fichero exportado: el mismo formato que escribiría una persona. */
export function configText(config: ProjectConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

/**
 * Escribe `pulse.config.json` en la raíz del proyecto. Si ya existe, no lo toca salvo que se pida
 * sobrescribir (la ventana pregunta antes). Nunca escribe a través de un enlace ni en otro sitio.
 */
export async function exportConfig(
  access: ProjectAccess,
  config: ProjectConfig,
  overwrite: boolean,
): Promise<'written' | 'exists'> {
  const target = path.join(access.root, PROJECT_CONFIG_FILE);
  let exists = false;
  try {
    const info = await lstat(target);
    if (info.isSymbolicLink() || !info.isFile()) throw new Error('No es un fichero normal');
    exists = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (exists && !overwrite) return 'exists';
  // `wx` falla si alguien lo crea entre medias: así no se pisa nada sin preguntar.
  await writeFile(target, configText(ProjectConfig.parse(config)), {
    encoding: 'utf8',
    flag: exists ? 'w' : 'wx',
  });
  return 'written';
}
