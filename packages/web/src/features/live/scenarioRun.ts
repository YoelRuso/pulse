// Lógica pura de lanzar un escenario guardado (ADR 0020): a qué recurso va cada paso y la ejecución
// en orden, que se para en el primer fallo. Cada paso es una acción normal del backend (ADR 0009).
import {
  ActionResult,
  resolveTarget,
  stepRequest,
  type ActionKind,
  type ActionRequest,
  type Connection,
  type GraphNode,
  type ResolvedTarget,
  type SavedScenario,
  type ScenarioAction,
  type TemplateValues,
} from '@pulse/shared';
import { apiRequest, jsonInit, type ApiResult } from './connectionClient.js';

/** Lo que hace cada paso, delante del nombre de su destino. */
export const ACTION_TEXT: Record<ActionKind, string> = {
  'sns-publish': 'Publicar en',
  'sqs-send': 'Enviar a',
  'lambda-invoke': 'Invocar',
  'events-put': 'Poner un evento en',
  's3-put': 'Subir a',
};

export interface PlannedStep {
  step: ScenarioAction;
  target: ResolvedTarget;
}

/** El destino de cada paso en la arquitectura que se ve ahora. */
export function planScenario(
  scenario: SavedScenario,
  nodes: readonly GraphNode[],
): { steps: PlannedStep[]; ready: boolean } {
  const steps = scenario.steps.map((step) => ({ step, target: resolveTarget(step, nodes) }));
  return { steps, ready: steps.every((s) => s.target.ok) };
}

export type StepStatus = 'pending' | 'waiting' | 'running' | 'done' | 'failed' | 'stopped';

export interface StepState {
  status: StepStatus;
  /** Por qué ha fallado. */
  message?: string;
}

export const initialSteps = (scenario: SavedScenario): StepState[] =>
  scenario.steps.map(() => ({ status: 'pending' }));

/** Lo que devuelve una Lambda que falla puede ser largo: aquí basta con el principio. */
const MAX_REASON = 200;

function failureOf(result: ActionResult): string {
  const reason = result.output?.trim() ?? '';
  if (reason === '') return 'La función ha fallado.';
  return `La función ha fallado: ${reason.length > MAX_REASON ? `${reason.slice(0, MAX_REASON)}…` : reason}`;
}

/**
 * Lanza un paso en `connection`, la de cuando se pulsó Lanzar. Si el backend ha cambiado de
 * LocalStack entre medias, lo rechaza: el front puede enterarse después de que pase.
 */
export const runStepApi = (
  request: ActionRequest,
  connection: Connection,
  fetchFn?: typeof fetch,
) =>
  apiRequest(
    ActionResult,
    '/api/actions/run',
    jsonInit('POST', { ...request, connection }),
    fetchFn,
  );

export interface RunPorts {
  act: (request: ActionRequest) => Promise<ApiResult<ActionResult>>;
  /** Espera, o termina antes si se detiene la ejecución. */
  wait: (ms: number, signal: AbortSignal) => Promise<void>;
  values: TemplateValues;
  onStep: (index: number, state: StepState) => void;
}

/**
 * Lanza los pasos uno a uno. Detener no corta la acción que ya está en curso, que LocalStack ya ha
 * recibido: no se lanza la siguiente.
 */
export async function runSteps(
  steps: readonly PlannedStep[],
  ports: RunPorts,
  signal: AbortSignal,
): Promise<'done' | 'failed' | 'stopped'> {
  const stopFrom = (index: number) => {
    for (let i = index; i < steps.length; i++) ports.onStep(i, { status: 'stopped' });
  };
  for (const [index, { step, target }] of steps.entries()) {
    const fail = (message: string) => {
      ports.onStep(index, { status: 'failed', message });
      stopFrom(index + 1);
      return 'failed' as const;
    };
    if (step.waitMs && !signal.aborted) {
      ports.onStep(index, { status: 'waiting' });
      await ports.wait(step.waitMs, signal);
    }
    if (signal.aborted) {
      stopFrom(index);
      return 'stopped';
    }
    if (!target.ok) return fail(target.message);
    const built = stepRequest(step, target.id, ports.values);
    if (!built.ok) return fail(built.message);
    ports.onStep(index, { status: 'running' });
    const result = await ports.act(built.request);
    if (!result.ok) return fail(result.message);
    if (result.value.failed) return fail(failureOf(result.value));
    ports.onStep(index, { status: 'done' });
  }
  return 'done';
}

/** El resumen de la ejecución, para quien no ve los pasos. */
export function runSummary(steps: readonly StepState[]): string {
  const total = steps.length;
  const at = (status: StepStatus) => steps.findIndex((s) => s.status === status);
  const failed = at('failed');
  if (failed !== -1) return `Ha fallado el paso ${failed + 1} de ${total}.`;
  const active = Math.max(at('running'), at('waiting'));
  if (active !== -1) return `Paso ${active + 1} de ${total}…`;
  if (at('stopped') !== -1) {
    return `Detenido: ${steps.filter((s) => s.status === 'done').length} de ${total} pasos lanzados.`;
  }
  return at('pending') === -1 ? 'Lanzado entero.' : `Lanzando ${total} pasos…`;
}
