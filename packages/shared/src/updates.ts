// Contrato entre la ventana y el proceso principal para las actualizaciones de la app de escritorio
// (ADR 0017). La ventana solo ve este estado: ni rutas, ni direcciones, ni el error original.
import { z } from 'zod';

/** Una línea de las notas de una versión, ya sin HTML. */
export const UpdateNote = z.object({
  kind: z.enum(['heading', 'item', 'text']),
  text: z.string().max(1000),
});
export type UpdateNote = z.infer<typeof UpdateNote>;

/**
 * - `idle`: aún no se ha comprobado (o no se pudo).
 * - `current`: esta es la última versión.
 * - `available`: hay una nueva, sin descargar.
 * - `ready`: descargada y comprobada, a falta de reiniciar.
 */
export const UpdatePhase = z.enum([
  'idle',
  'checking',
  'current',
  'available',
  'downloading',
  'ready',
  'installing',
]);
export type UpdatePhase = z.infer<typeof UpdatePhase>;

export const UpdateStatus = z.object({
  /** La versión que está corriendo. */
  version: z.string(),
  /** Si esta copia se puede actualizar sola: en desarrollo o fuera de un instalador, no. */
  supported: z.boolean(),
  /** Si se busca una versión nueva al abrir la app. */
  auto: z.boolean(),
  phase: UpdatePhase,
  /** La versión nueva, desde que se encuentra. */
  next: z.object({ version: z.string(), notes: z.array(UpdateNote) }).nullable(),
  /** Lo descargado, de 0 a 100. */
  percent: z.number().min(0).max(100),
  /** Lo último que falló, contado para quien usa la app. */
  error: z.string().nullable(),
});
export type UpdateStatus = z.infer<typeof UpdateStatus>;
