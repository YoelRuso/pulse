// Configuración por proyecto: `pulse.config.json` en la raíz del proyecto observado (ADR 0013).
// El fichero viene del proyecto, no de Pulse: se trata como entrada no fiable. El esquema es
// estricto (un campo que no conoce es un error, no algo que se ignora) y el backend aplica además
// sus propias reglas, como la de que el endpoint sea local.
import { z } from 'zod';
import { Connection } from './connection.js';
import { SavedScenarios } from './savedScenario.js';

export const PROJECT_CONFIG_FILE = 'pulse.config.json';

/** Más que esto no es una configuración: es otra cosa. */
export const MAX_PROJECT_CONFIG_BYTES = 64 * 1024;

/**
 * Patrón de nombre de recurso, con `*` como comodín: `urbanmove-*`. Se compara con el nombre del
 * recurso (el de la cola, el tópico, la Lambda…), sin distinguir mayúsculas.
 */
export const NamePattern = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9._:/*-]+$/, {
    message: 'Un patrón solo lleva letras, números, . _ : / - y el comodín *',
  });

/**
 * Dónde está el identificador de correlación en el cuerpo del mensaje, como `$.metadata.traceId`.
 * Solo nombres separados por puntos: sin índices ni filtros de JSONPath.
 */
export const CorrelationIdPath = z.string().regex(/^\$(\.[A-Za-z_$][A-Za-z0-9_$-]*){1,8}$/, {
  message: 'La ruta tiene que ser como $.campo o $.campo.subcampo',
});

/** Pasa `$.metadata.traceId` a `['metadata', 'traceId']`. */
export function correlationKeys(path: string): string[] {
  return path.split('.').slice(1);
}

const DomainName = z.string().trim().min(1).max(60);

/** Id de un nodo propio: corto y sin espacios, porque se usa en `extraEdges`. */
export const ExtraNodeId = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/, {
  message: 'El id solo lleva letras, números, . _ - (hasta 64)',
});

/**
 * Un servicio propio que LocalStack no conoce, como un contenedor o una app. El backend comprueba
 * además que la URL de salud sea local, con la misma regla que el endpoint.
 */
export const ExtraNode = z.strictObject({
  id: ExtraNodeId,
  kind: z.enum(['container', 'app']).optional().describe('container (por defecto) o app.'),
  label: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .optional()
    .describe('Nombre en el lienzo. Sin él, el id.'),
  health: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .optional()
    .describe('URL local que responde 2xx si el servicio está bien, como /actuator/health.'),
  group: DomainName.optional().describe('Dominio del nodo en la vista «Por dominio».'),
});
export type ExtraNode = z.infer<typeof ExtraNode>;

/** Un extremo de `extraEdges`: el id de un nodo propio, o el nombre o el ARN de un recurso. */
const NodeRef = z.string().min(1).max(2048);

export const ExtraEdge = z.strictObject({ source: NodeRef, target: NodeRef });
export type ExtraEdge = z.infer<typeof ExtraEdge>;

/** Id en el grafo de un nodo propio: no puede coincidir con un ARN ni con una URL de cola. */
const EXTRA_PREFIX = 'pulse:node/';
export const extraNodeId = (id: string) => `${EXTRA_PREFIX}${id}`;
/** Es un nodo propio de `pulse.config.json`, no un recurso de LocalStack. */
export const isExtraNodeId = (id: string) => id.startsWith(EXTRA_PREFIX);

export const ProjectConfig = z.strictObject({
  $schema: z.string().max(500).optional().describe('Esquema JSON del fichero, para el editor.'),
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .optional()
    .describe('Nombre del proyecto en la cabecera de Pulse. Sin él, el de la carpeta.'),
  /** LocalStack del proyecto. Tiene que ser local: el backend rechaza cualquier otro. */
  endpoint: Connection.shape.endpoint
    .optional()
    .describe('LocalStack del proyecto, como http://localhost:4566. Tiene que ser local.'),
  region: Connection.shape.region.optional().describe('Región de AWS, como us-east-1.'),
  include: z
    .array(NamePattern)
    .min(1)
    .max(50)
    .optional()
    .describe('Solo se enseñan los recursos cuyo nombre encaja con algún patrón (comodín *).'),
  /** Dominio fijado a mano: gana a la etiqueta y a lo deducido (ADR 0011). */
  groups: z
    .record(DomainName, z.array(NamePattern).min(1).max(100))
    .refine((g) => Object.keys(g).length <= 50, { message: 'Como mucho 50 dominios' })
    .optional()
    .describe('Dominio de cada recurso, fijado a mano: { "Reservas": ["reservas-*"] }.'),
  correlationIdPath: CorrelationIdPath.optional().describe(
    'Dónde está el identificador de correlación en el mensaje, como $.metadata.traceId.',
  ),
  extraNodes: z
    .array(ExtraNode)
    .max(50)
    .refine((nodes) => new Set(nodes.map((n) => n.id)).size === nodes.length, {
      message: 'Hay dos nodos con el mismo id',
    })
    .optional()
    .describe('Servicios propios que LocalStack no conoce: contenedores o apps.'),
  extraEdges: z
    .array(ExtraEdge)
    .max(200)
    .optional()
    .describe('Conexiones que no se descubren. Cada extremo es un id de extraNodes o un recurso.'),
  scenarios: SavedScenarios.optional().describe(
    'Secuencias de acciones con nombre, para lanzarlas desde Pulse (ADR 0020).',
  ),
});
export type ProjectConfig = z.infer<typeof ProjectConfig>;

export type ParsedProjectConfig =
  { ok: true; config: ProjectConfig } | { ok: false; error: string };

/** Lee el texto del fichero. El error se puede enseñar tal cual: dice qué campo falla. */
export function parseProjectConfig(text: string): ParsedProjectConfig {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: `${PROJECT_CONFIG_FILE} no es un JSON válido` };
  }
  const parsed = ProjectConfig.safeParse(json);
  if (parsed.success) return { ok: true, config: parsed.data };
  const issue = parsed.error.issues[0];
  const where = issue?.path.length ? issue.path.join('.') : 'raíz';
  const what =
    issue?.code === 'unrecognized_keys'
      ? `campo desconocido ${issue.keys.map((k) => `«${k}»`).join(', ')}`
      : (issue?.message ?? 'valor no válido');
  return { ok: false, error: `${PROJECT_CONFIG_FILE} (${where}): ${what}` };
}

/** Lo que el front sabe del proyecto: `GET /api/project`. Nunca rutas del disco. */
export const ProjectSummary = z.object({
  /** Nombre del proyecto, o `null` si no hay ninguno abierto. */
  name: z.string().nullable(),
  /** Hay un `pulse.config.json` válido. */
  configured: z.boolean(),
  /** La conexión que pide el fichero, si pide una. */
  connection: Connection.optional(),
  /** Los escenarios guardados del fichero, si tiene alguno (ADR 0020). */
  scenarios: SavedScenarios.optional(),
  /** Por qué no se ha podido usar el fichero. */
  issue: z.string().optional(),
});
export type ProjectSummary = z.infer<typeof ProjectSummary>;
