// Lo que propone el análisis de un proyecto para su `pulse.config.json`: servicios propios, las
// conexiones que se ven en su código y la conexión con LocalStack. Cada propuesta dice de qué
// fichero y línea sale, para que el usuario decida en el asistente. Lo calcula el proceso
// principal de la app de escritorio leyendo la carpeta (nunca escribe).
import { z } from 'zod';
import { RelativePath } from './project.js';
import { ExtraNodeId, ProjectConfig } from './projectConfig.js';

/** De dónde sale una propuesta. */
export const Evidence = z.object({
  file: RelativePath,
  line: z.number().int().positive().optional(),
  /** La línea, recortada: lo que el usuario reconoce. */
  text: z.string().max(200),
});
export type Evidence = z.infer<typeof Evidence>;

export const ServiceProposal = z.object({
  id: ExtraNodeId,
  label: z.string().min(1).max(80),
  kind: z.enum(['container', 'app']),
  /** «Spring Boot», «React (Vite)», «PostgreSQL»… */
  tech: z.string().max(60),
  /** Puerto en este equipo, si se ha podido saber. */
  port: z.number().int().min(1).max(65535).nullable(),
  /** Ruta de salud HTTP, si la tiene (por ejemplo `/actuator/health`). */
  healthPath: z.string().max(200).nullable(),
  group: z.string().max(80).nullable(),
  /** No está en el repositorio: solo se sabe que alguien lo llama. */
  external: z.boolean(),
  /** Si el asistente lo propone marcado. */
  suggested: z.boolean(),
  evidence: z.array(Evidence).max(20),
});
export type ServiceProposal = z.infer<typeof ServiceProposal>;

export const EdgeProposal = z.object({
  /** Id de un servicio propuesto o nombre de un recurso de LocalStack. */
  source: z.string().min(1).max(200),
  target: z.string().min(1).max(200),
  /** Llamada HTTP, publicación en un tópico o consumo de una cola. */
  via: z.enum(['http', 'publish', 'consume']),
  evidence: z.array(Evidence).max(20),
});
export type EdgeProposal = z.infer<typeof EdgeProposal>;

const Found = z.object({ value: z.string().max(200), evidence: z.array(Evidence).max(20) });

export const ProjectAnalysis = z.object({
  name: z.string().max(80),
  endpoint: Found.nullable(),
  region: Found.nullable(),
  services: z.array(ServiceProposal).max(100),
  edges: z.array(EdgeProposal).max(500),
  /** Cuánto se ha mirado: si se cortó, el proyecto era más grande que los límites. */
  scanned: z.object({ files: z.number().int().nonnegative(), truncated: z.boolean() }),
});
export type ProjectAnalysis = z.infer<typeof ProjectAnalysis>;

/** De dónde sale la configuración del proyecto abierto (ADR 0014). */
export const ConfigSource = z.enum(['project', 'pulse']);
export type ConfigSource = z.infer<typeof ConfigSource>;

/** Lo que el asistente necesita saber de la configuración actual. */
export const ProjectConfigStatus = z.object({
  /** `project`: su propio `pulse.config.json`, que manda. `pulse`: guardada en Pulse. */
  source: ConfigSource.nullable(),
  config: ProjectConfig.nullable(),
  /** Por qué no se ha podido usar el fichero del proyecto. */
  issue: z.string().max(500).optional(),
});
export type ProjectConfigStatus = z.infer<typeof ProjectConfigStatus>;

/** Al exportar: escrito, o ya había un fichero y no se ha tocado. */
export const ExportResult = z.enum(['written', 'exists']);
export type ExportResult = z.infer<typeof ExportResult>;
