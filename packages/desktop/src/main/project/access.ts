// Lectura del proyecto observado, limitada a la carpeta que eligió el usuario. Todo lo que pide la
// ventana pasa por aquí: las rutas se resuelven con `realpath` (así un enlace simbólico no saca de
// la carpeta) y se comprueba que el resultado sigue dentro de la raíz (ADR 0005).
import {
  PROJECT_LIMITS,
  RelativePath,
  type DirEntry,
  type DirListing,
  type FileContent,
} from '@pulse/shared';
import { open, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { isEnvFile, isSecretFile, maskEnv } from './secrets.js';

/** Carpetas que no se muestran: el historial de git no es código del proyecto. */
const HIDDEN_DIRS = new Set(['.git']);
const BINARY_SNIFF_BYTES = 8192;

export class OutsideProjectError extends Error {
  constructor() {
    super('La ruta está fuera del proyecto');
  }
}

/** `target` es `root` o está dentro (en Windows, sin distinguir mayúsculas). */
export function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export class ProjectAccess {
  private constructor(private readonly realRoot: string) {}

  /** Abre una carpeta como proyecto; falla si no existe o no es una carpeta. */
  static async open(root: string): Promise<ProjectAccess> {
    const real = await realpath(root);
    if (!(await stat(real)).isDirectory()) throw new Error('El proyecto tiene que ser una carpeta');
    return new ProjectAccess(real);
  }

  get name(): string {
    return path.basename(this.realRoot);
  }

  get root(): string {
    return this.realRoot;
  }

  /** Ruta real de algo del proyecto; lanza `OutsideProjectError` si queda fuera. */
  async resolve(rel: string): Promise<string> {
    const valid = RelativePath.parse(rel);
    const candidate = path.join(this.realRoot, ...(valid === '' ? [] : valid.split('/')));
    if (!isInside(this.realRoot, candidate)) throw new OutsideProjectError();
    const real = await realpath(candidate);
    if (!isInside(this.realRoot, real)) throw new OutsideProjectError();
    return real;
  }

  async list(rel: string): Promise<DirListing> {
    const dir = await this.resolve(rel);
    const dirents = await readdir(dir, { withFileTypes: true });
    const entries: DirEntry[] = [];

    for (const d of dirents) {
      if (HIDDEN_DIRS.has(d.name)) continue;
      const childPath = rel === '' ? d.name : `${rel}/${d.name}`;
      // Nombres que no se pueden representar como ruta del proyecto (por ejemplo, con `\`).
      if (!RelativePath.safeParse(childPath).success) continue;
      try {
        // Los enlaces simbólicos se siguen solo si apuntan dentro del proyecto.
        const real = await this.resolve(childPath);
        const info = await stat(real);
        if (!info.isDirectory() && !info.isFile()) continue;
        entries.push({
          name: d.name,
          path: childPath,
          type: info.isDirectory() ? 'dir' : 'file',
          size: info.isFile() ? info.size : 0,
        });
      } catch {
        // Enlace roto, sin permiso o fuera del proyecto: no se muestra.
      }
    }

    entries.sort(
      (a, b) =>
        (a.type === b.type ? 0 : a.type === 'dir' ? -1 : 1) ||
        a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }),
    );
    const truncated = entries.length > PROJECT_LIMITS.maxDirEntries;
    return { entries: entries.slice(0, PROJECT_LIMITS.maxDirEntries), truncated };
  }

  async read(rel: string): Promise<FileContent> {
    const file = await this.resolve(rel);
    const info = await stat(file);
    if (!info.isFile()) throw new Error('No es un archivo');
    // Se mira el nombre pedido y el real: un enlace `notas.txt → .env` o un alias de Windows
    // (`.ENV`, `.env::$DATA`) no pueden saltarse el ocultado.
    const names = [path.basename(rel), path.basename(file)];
    const secret = names.some(isSecretFile);
    const env = names.some(isEnvFile);

    if (secret) return { kind: 'secret' };
    if (info.size > PROJECT_LIMITS.maxFileBytes) return { kind: 'too-large', size: info.size };

    const handle = await open(file, 'r');
    try {
      const buffer = await handle.readFile();
      if (buffer.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return { kind: 'binary' };
      const text = buffer.toString('utf8');
      if (env) return { kind: 'text', ...maskEnv(text) };
      return { kind: 'text', content: text, masked: false };
    } finally {
      await handle.close();
    }
  }
}
