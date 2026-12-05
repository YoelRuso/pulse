// El último proyecto abierto, guardado en la carpeta de datos de la app para reabrirlo al arrancar.
import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';

const Remembered = z.object({ root: z.string().min(1) });

export async function loadRemembered(file: string): Promise<string | null> {
  try {
    const parsed = Remembered.safeParse(JSON.parse(await readFile(file, 'utf8')));
    return parsed.success ? parsed.data.root : null;
  } catch {
    // No existe o está dañado: se empieza sin proyecto.
    return null;
  }
}

export async function saveRemembered(file: string, root: string | null): Promise<void> {
  await writeFile(file, JSON.stringify(root === null ? {} : { root }), 'utf8');
}
