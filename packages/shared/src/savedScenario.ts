// Escenarios guardados (ADR 0020): una secuencia de acciones con nombre que se lanza con un clic en
// vivo. Son las mismas acciones del detalle de un recurso (ADR 0009), así que cada paso acaba en un
// `ActionRequest`. No confundir con `Scenario`, el recorrido de ejemplo del modo simulación.
import { z } from 'zod';
import { ActionRequest, type ActionKind } from './actions.js';
import type { GraphNode } from './model.js';
import { RecentProjectId } from './project.js';

/** Más espera que esto no es un escenario: es una programación. */
export const MAX_STEP_WAIT_MS = 60_000;

/** El destino: el nombre del recurso o su ARN. Se busca en la arquitectura al lanzar. */
const StepTarget = z
  .string()
  .min(1)
  .max(1024)
  .describe('Nombre del recurso en el lienzo, o su ARN.');

/** Un mensaje: texto tal cual o JSON escrito directamente en el fichero, sin escapar comillas. */
const Content = z
  .union([z.string(), z.record(z.string(), z.unknown()), z.array(z.unknown())])
  .describe('Texto o JSON. Admite {{runId}}, {{uuid}} y {{now}}.');

const waitMs = z
  .number()
  .int()
  .min(0)
  .max(MAX_STEP_WAIT_MS)
  .optional()
  .describe('Milisegundos de espera antes de este paso (60000 como mucho).');

const messageStep = { target: StepTarget, body: Content, groupId: z.string().optional(), waitMs };

const StepShape = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('sns-publish'), ...messageStep }),
  z.strictObject({ action: z.literal('sqs-send'), ...messageStep }),
  z.strictObject({
    action: z.literal('lambda-invoke'),
    target: StepTarget,
    payload: Content,
    waitMs,
  }),
  z.strictObject({
    action: z.literal('events-put'),
    target: StepTarget,
    source: z.string(),
    detailType: z.string(),
    detail: Content,
    waitMs,
  }),
  z.strictObject({
    action: z.literal('s3-put'),
    target: StepTarget,
    key: z.string(),
    body: Content,
    waitMs,
  }),
]);

/** Lo que cambia en cada ejecución. Los valores no llevan nada que haya que escapar en JSON. */
export interface TemplateValues {
  /** El mismo en todos los pasos de una ejecución: sirve de identificador de correlación. */
  runId: string;
  /** Uno nuevo cada vez que aparece. */
  uuid: () => string;
  now: () => Date;
}

/** Sustituye `{{runId}}`, `{{uuid}}` y `{{now}}`. Otro nombre se deja como está: no es de Pulse. */
export function fillTemplate(text: string, values: TemplateValues): string {
  return text.replace(/\{\{\s*(runId|uuid|now)\s*\}\}/g, (_match, name: string) => {
    if (name === 'runId') return values.runId;
    return name === 'uuid' ? values.uuid() : values.now().toISOString();
  });
}

const asText = (content: z.infer<typeof Content>) =>
  typeof content === 'string' ? content : JSON.stringify(content);

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export type StepRequest = { ok: true; request: ActionRequest } | { ok: false; message: string };

/**
 * La petición de un paso, con las plantillas rellenas y validada con el mismo esquema que usa el
 * backend. `target` es el ARN ya resuelto.
 */
export function stepRequest(
  step: z.infer<typeof StepShape>,
  target: string,
  values: TemplateValues,
): StepRequest {
  const fill = (text: string) => fillTemplate(text, values);
  const { action } = step;
  let candidate: Record<string, unknown>;
  switch (action) {
    case 'sns-publish':
    case 'sqs-send':
      candidate = {
        body: fill(asText(step.body)),
        ...(step.groupId === undefined ? {} : { groupId: fill(step.groupId) }),
      };
      break;
    case 'lambda-invoke':
      candidate = { payload: fill(asText(step.payload)) };
      break;
    case 'events-put':
      candidate = {
        source: fill(step.source),
        detailType: fill(step.detailType),
        detail: fill(asText(step.detail)),
      };
      break;
    case 's3-put': {
      const body = fill(asText(step.body));
      candidate = {
        key: fill(step.key),
        body,
        contentType: isJson(body) ? 'application/json' : 'text/plain',
      };
      break;
    }
  }
  const parsed = ActionRequest.safeParse({ action, target, ...candidate });
  return parsed.success
    ? { ok: true, request: parsed.data }
    : { ok: false, message: parsed.error.issues[0]?.message ?? 'Paso no válido' };
}

/** Valores de muestra para comprobar un paso sin lanzarlo. */
const SAMPLE: TemplateValues = {
  runId: '00000000-0000-4000-8000-000000000000',
  uuid: () => '00000000-0000-4000-8000-000000000000',
  now: () => new Date(0),
};

/**
 * Un paso. Las reglas de las acciones (tamaño, JSON, grupo en FIFO…) se comprueban ya aquí con
 * valores de muestra: un error del fichero se ve al abrirlo, no a mitad de una ejecución.
 */
export const ScenarioAction = StepShape.superRefine((step, ctx) => {
  const built = stepRequest(step, step.target, SAMPLE);
  if (!built.ok) ctx.addIssue({ code: 'custom', message: built.message });
});
export type ScenarioAction = z.infer<typeof ScenarioAction>;

export const SavedScenario = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, { message: 'Falta el nombre del escenario' })
    .max(80, { message: 'El nombre pasa de 80 caracteres' })
    .describe('Nombre en la lista de escenarios.'),
  description: z.string().trim().min(1).max(300).optional().describe('Qué prueba, en una frase.'),
  steps: z
    .array(ScenarioAction)
    .min(1, { message: 'Un escenario necesita al menos un paso' })
    .max(20, { message: 'Un escenario tiene 20 pasos como mucho' })
    .describe('Las acciones, en orden. Si una falla, las siguientes no se lanzan.'),
});
export type SavedScenario = z.infer<typeof SavedScenario>;

/** Los escenarios de un proyecto. El nombre los distingue, así que no se repite. */
export const SavedScenarios = z
  .array(SavedScenario)
  .max(50, { message: 'Como mucho 50 escenarios' })
  .refine((list) => new Set(list.map((s) => s.name)).size === list.length, {
    message: 'Hay dos escenarios con el mismo nombre',
  });

/**
 * Los escenarios que el usuario guarda en Pulse, fuera de la carpeta del proyecto. El id es el del
 * proyecto al que pertenecen: al guardar se comprueba, para no dejarlos en otro que se haya abierto.
 */
export const OwnScenarios = z.object({ project: RecentProjectId, scenarios: SavedScenarios });
export type OwnScenarios = z.infer<typeof OwnScenarios>;

const TARGET_KIND: Record<ActionKind, GraphNode['kind']> = {
  'sns-publish': 'topic',
  'sqs-send': 'queue',
  'lambda-invoke': 'lambda',
  'events-put': 'eventbus',
  's3-put': 'bucket',
};

const KIND_NAME: Record<ActionKind, string> = {
  'sns-publish': 'ningún tópico',
  'sqs-send': 'ninguna cola',
  'lambda-invoke': 'ninguna Lambda',
  'events-put': 'ningún bus',
  's3-put': 'ningún bucket',
};

export type ResolvedTarget =
  { ok: true; id: string; label: string } | { ok: false; message: string };

/**
 * El recurso al que apunta un paso, por su ARN o su nombre. Solo cuentan los del tipo de la acción:
 * una cola y un tópico pueden llamarse igual. Un nombre que llevan dos recursos no vale: sería
 * adivinar.
 */
export function resolveTarget(
  step: Pick<ScenarioAction, 'action' | 'target'>,
  nodes: readonly GraphNode[],
): ResolvedTarget {
  const candidates = nodes.filter((n) => n.kind === TARGET_KIND[step.action]);
  const exact = candidates.find((n) => n.id === step.target);
  if (exact) return { ok: true, id: exact.id, label: exact.label };
  const named = candidates.filter((n) => n.label === step.target);
  if (named.length === 1) return { ok: true, id: named[0]!.id, label: named[0]!.label };
  return {
    ok: false,
    message:
      named.length === 0
        ? `No hay ${KIND_NAME[step.action]} «${step.target}»`
        : `Hay varios recursos llamados «${step.target}»: usa su ARN`,
  };
}
