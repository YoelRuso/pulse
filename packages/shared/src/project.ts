// Contrato entre la ventana y el proceso principal para leer el proyecto observado (ADR 0005).
// El proceso principal valida con estos esquemas lo que pide la ventana, y la ventana valida lo
// que recibe: por IPC no se confía en nadie.
import { z } from 'zod';

/**
 * Ruta dentro del proyecto, relativa a su raíz y con `/`. La raíz es la cadena vacía.
 * Se rechaza lo que podría salir de la carpeta: rutas absolutas, `..`, `\` y el carácter nulo.
 */
export const RelativePath = z
  .string()
  .max(1024)
  .refine(
    (p) =>
      !p.includes('\0') &&
      !p.includes('\\') &&
      // `:` abre flujos alternativos en Windows (`.env::$DATA`) y rutas de unidad.
      !p.includes(':') &&
      !p.startsWith('/') &&
      !/^[a-zA-Z]:/.test(p) &&
      p
        .split('/')
        .every(
          (part, i, parts) => part !== '..' && part !== '.' && (part !== '' || parts.length === 1),
        ),
    { message: 'Ruta no válida dentro del proyecto' },
  );
export type RelativePath = z.infer<typeof RelativePath>;

export const ProjectInfo = z.object({
  /** Solo el nombre de la carpeta: la ruta absoluta no sale del proceso principal. */
  name: z.string(),
});
export type ProjectInfo = z.infer<typeof ProjectInfo>;

/** Id opaco de un proyecto reciente: la ventana lo devuelve para abrirlo sin ver la ruta. */
export const RecentProjectId = z.string().regex(/^[0-9a-f]{16}$/);

/** Un proyecto de la pantalla de inicio. */
export const RecentProject = z.object({
  id: RecentProjectId,
  name: z.string(),
  /** La carpeta que lo contiene (solo su nombre), para distinguir dos con el mismo nombre. */
  location: z.string(),
  openedAt: z.iso.datetime(),
  /** La carpeta sigue existiendo. */
  available: z.boolean(),
  /** Tiene `pulse.config.json` en la raíz (ADR 0013). */
  configured: z.boolean(),
});
export type RecentProject = z.infer<typeof RecentProject>;

export const DirEntry = z.object({
  name: z.string(),
  path: RelativePath,
  type: z.enum(['dir', 'file']),
  size: z.number().int().nonnegative(),
});
export type DirEntry = z.infer<typeof DirEntry>;

export const DirListing = z.object({
  entries: z.array(DirEntry),
  /** La carpeta tenía más entradas de las que se devuelven. */
  truncated: z.boolean(),
});
export type DirListing = z.infer<typeof DirListing>;

export const FileContent = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    content: z.string(),
    /** Se han ocultado valores secretos (archivos `.env`). */
    masked: z.boolean(),
  }),
  z.object({ kind: z.literal('binary') }),
  /** Archivos de claves: no se leen. */
  z.object({ kind: z.literal('secret') }),
  z.object({ kind: z.literal('too-large'), size: z.number().int().nonnegative() }),
]);
export type FileContent = z.infer<typeof FileContent>;

/** Límites de lectura, compartidos para que la ventana pueda explicarlos. */
export const PROJECT_LIMITS = {
  maxFileBytes: 1024 * 1024,
  maxDirEntries: 2000,
} as const;
