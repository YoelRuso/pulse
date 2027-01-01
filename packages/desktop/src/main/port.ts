// El puerto del backend dentro de la app. Se recuerda entre arranques porque la ventana guarda sus
// preferencias en `localStorage`, que va por origen: con otro puerto empezaría de cero (ADR 0021).
import { randomInt } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';

/**
 * De dónde se elige: por debajo de los puertos que Linux (desde 32768) y Windows (desde 49152)
 * reparten solos, para que otro programa no se lo encuentre asignado por casualidad.
 */
export const PORT_RANGE = { min: 20_000, max: 32_000 } as const;
/** Puertos que se prueban la primera vez antes de dejar que elija el sistema. */
const ATTEMPTS = 10;

const Saved = z.object({ port: z.number().int().min(PORT_RANGE.min).max(PORT_RANGE.max) });

/**
 * El puerto guardado, o `null` si no hay o no vale. `unreadable` si el fichero está y no se puede leer
 * ahora (un antivirus que lo bloquea, por ejemplo): elegir otro perdería las preferencias para siempre.
 */
async function readPort(file: string): Promise<number | null | 'unreadable'> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : 'unreadable';
  }
  try {
    return Saved.parse(JSON.parse(text)).port;
  } catch {
    return null;
  }
}

/** Lo tiene otro programa, o el sistema lo reserva (Windows responde `EACCES`, con Hyper-V). */
const isTaken = (error: unknown) =>
  ['EADDRINUSE', 'EACCES'].includes((error as NodeJS.ErrnoException | null)?.code ?? '');

/**
 * Pone a escuchar el backend en el puerto de siempre. `listen` recibe el puerto (0: el que dé el
 * sistema) y falla si no puede usarlo. Si el recordado está ocupado se usa otro solo esta vez: el
 * guardado no se toca, y las preferencias vuelven cuando quede libre.
 */
export async function listenOnRememberedPort(
  file: string,
  listen: (port: number) => Promise<unknown>,
  pick: () => number = () => randomInt(PORT_RANGE.min, PORT_RANGE.max + 1),
): Promise<void> {
  const tryPort = async (port: number) => {
    try {
      await listen(port);
      return true;
    } catch (error) {
      if (isTaken(error)) return false;
      throw error;
    }
  };

  const saved = await readPort(file);
  if (saved !== null) {
    if (saved === 'unreadable' || !(await tryPort(saved))) await listen(0);
    return;
  }
  for (let i = 0; i < ATTEMPTS; i++) {
    const port = pick();
    if (!(await tryPort(port))) continue;
    // Si no se puede guardar, Pulse funciona igual: solo no recordará las preferencias.
    await writeFile(file, JSON.stringify({ port }), 'utf8').catch(() => undefined);
    return;
  }
  await listen(0);
}
