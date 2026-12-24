// Lo que se recuerda de las actualizaciones, en la carpeta de datos de la app.
import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';

const UpdatePrefs = z.object({
  /** Si se busca una versión nueva al abrir. */
  auto: z.boolean(),
  /** La instalación que se dejó en marcha al salir, para saber al volver si llegó a hacerse. */
  attempt: z.object({ from: z.string(), to: z.string() }).nullable().default(null),
});
export type UpdatePrefs = z.infer<typeof UpdatePrefs>;

/** Sin archivo, o si está dañado, se busca: es el valor de fábrica. */
export async function loadPrefs(file: string): Promise<UpdatePrefs> {
  try {
    return UpdatePrefs.parse(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return { auto: true, attempt: null };
  }
}

export async function savePrefs(file: string, prefs: UpdatePrefs): Promise<void> {
  await writeFile(file, JSON.stringify(prefs), 'utf8');
}
