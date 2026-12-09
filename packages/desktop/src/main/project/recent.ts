// Proyectos recientes, para la pantalla de inicio. Se guardan en la carpeta de datos de la app,
// nunca en el proyecto. La ventana no ve las rutas absolutas (ADR 0005): cada proyecto le llega con
// un id opaco, su nombre y la carpeta que lo contiene, que basta para distinguir dos con el mismo
// nombre.
import { PROJECT_CONFIG_FILE, type RecentProject } from '@pulse/shared';
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

/** Los que se recuerdan; al pasar de aquí se olvida el que lleva más tiempo sin abrirse. */
export const MAX_RECENT = 12;

const Entry = z.object({ root: z.string().min(1), openedAt: z.iso.datetime() });
export type RecentEntry = z.infer<typeof Entry>;

/** Id estable y opaco de una carpeta: la ventana lo devuelve para abrirla sin ver la ruta. */
export function recentId(root: string): string {
  // En Windows la misma carpeta puede llegar con otra combinación de mayúsculas.
  const key = process.platform === 'win32' ? root.toLowerCase() : root;
  return createHash('sha256').update(key).digest('hex').slice(0, 16);
}

/** Transiciones puras, para probarlas sin disco. */
export const recentReducers = {
  /** Abrir un proyecto lo pone el primero. */
  touch(list: readonly RecentEntry[], root: string, now: Date): RecentEntry[] {
    const id = recentId(root);
    const rest = list.filter((e) => recentId(e.root) !== id);
    return [{ root, openedAt: now.toISOString() }, ...rest].slice(0, MAX_RECENT);
  },
  forget(list: readonly RecentEntry[], id: string): RecentEntry[] {
    return list.filter((e) => recentId(e.root) !== id);
  },
  find(list: readonly RecentEntry[], id: string): RecentEntry | undefined {
    return list.find((e) => recentId(e.root) === id);
  },
};

/** Lo guardado puede estar dañado o venir de otra versión: lo que no vale se descarta. */
export async function loadRecent(file: string): Promise<RecentEntry[]> {
  try {
    const raw: unknown = JSON.parse(await readFile(file, 'utf8'));
    const list = Array.isArray(raw) ? raw : [];
    return list.flatMap((e) => {
      const parsed = Entry.safeParse(e);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

export async function saveRecent(file: string, list: readonly RecentEntry[]): Promise<void> {
  await writeFile(file, JSON.stringify(list, null, 2), 'utf8');
}

/**
 * El antiguo `project.json` (solo el último proyecto) pasa a ser el primero de la lista. Así
 * quien actualiza no pierde su proyecto.
 */
export async function migrateRemembered(file: string, now: Date): Promise<RecentEntry[]> {
  try {
    const raw = JSON.parse(await readFile(file, 'utf8')) as { root?: unknown };
    return typeof raw.root === 'string' && raw.root.length > 0
      ? [{ root: raw.root, openedAt: now.toISOString() }]
      : [];
  } catch {
    return [];
  }
}

const exists = async (p: string, kind: 'dir' | 'file') => {
  try {
    const s = await stat(p);
    return kind === 'dir' ? s.isDirectory() : s.isFile();
  } catch {
    return false;
  }
};

/** Lo que ve la ventana de cada proyecto reciente: sin la ruta absoluta. */
export async function describeRecent(list: readonly RecentEntry[]): Promise<RecentProject[]> {
  return Promise.all(
    list.map(async (e) => {
      const available = await exists(e.root, 'dir');
      return {
        id: recentId(e.root),
        name: path.basename(e.root) || e.root,
        location: path.basename(path.dirname(e.root)),
        openedAt: e.openedAt,
        available,
        configured: available && (await exists(path.join(e.root, PROJECT_CONFIG_FILE), 'file')),
      };
    }),
  );
}
