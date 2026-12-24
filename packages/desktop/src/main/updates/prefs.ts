// La única preferencia de las actualizaciones, en la carpeta de datos de la app: si se busca una
// versión nueva al abrir.
import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';

const Prefs = z.object({ auto: z.boolean() });

/** Sin archivo, o si está dañado, se busca: es el valor de fábrica. */
export async function loadAuto(file: string): Promise<boolean> {
  try {
    return Prefs.parse(JSON.parse(await readFile(file, 'utf8'))).auto;
  } catch {
    return true;
  }
}

export async function saveAuto(file: string, auto: boolean): Promise<void> {
  await writeFile(file, JSON.stringify({ auto }), 'utf8');
}
