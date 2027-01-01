// Los escenarios que el usuario guarda desde la app (ADR 0020), en la carpeta de datos de Pulse y un
// fichero por proyecto. Van aparte de la configuración: se pueden guardar aunque el proyecto tenga su
// propio `pulse.config.json`, y nunca se escribe en su carpeta.
import { SavedScenarios, type SavedScenario } from '@pulse/shared';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { recentId } from './recent.js';

export class StoredScenarios {
  constructor(private readonly dir: string) {}

  private fileFor(root: string): string {
    return path.join(this.dir, `${recentId(root)}.json`);
  }

  /**
   * Los guardados del proyecto. Un fichero que existe y no se entiende es un error, no una lista
   * vacía: al guardar encima se perdería lo que hubiera.
   */
  async read(root: string): Promise<SavedScenario[]> {
    let text: string;
    try {
      text = await readFile(this.fileFor(root), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    return SavedScenarios.parse(JSON.parse(text));
  }

  async write(root: string, scenarios: readonly SavedScenario[]): Promise<void> {
    // Lee antes para no sustituir un fichero que no se entiende.
    await this.read(root);
    const file = this.fileFor(root);
    if (scenarios.length === 0) return rm(file, { force: true });
    await mkdir(this.dir, { recursive: true });
    // Aparte y de una vez: un corte a mitad no deja el fichero a medias.
    await writeFile(`${file}.tmp`, JSON.stringify(scenarios, null, 2), 'utf8');
    await rename(`${file}.tmp`, file);
  }
}
