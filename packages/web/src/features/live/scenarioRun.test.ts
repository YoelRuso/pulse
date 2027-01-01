import type { ActionRequest, ActionResult, GraphNode, SavedScenario } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import type { ApiResult } from './connectionClient.js';
import {
  initialSteps,
  planScenario,
  runStepApi,
  runSteps,
  runSummary,
  type RunPorts,
  type StepState,
} from './scenarioRun.js';
import { abortableWait } from './useScenarioRun.js';

const TOPIC = 'arn:aws:sns:sa-east-1:210987654321:envios';
const QUEUE = 'arn:aws:sqs:sa-east-1:210987654321:envios-q';
const NODES: GraphNode[] = [
  { id: TOPIC, kind: 'topic', label: 'envios' },
  { id: QUEUE, kind: 'queue', label: 'envios-q' },
];
const SCENARIO: SavedScenario = {
  name: 'Envío',
  steps: [
    { action: 'sns-publish', target: 'envios', body: { traceId: '{{runId}}' } },
    { action: 'sqs-send', target: 'envios-q', body: '{{runId}}', waitMs: 500 },
    { action: 'sqs-send', target: 'envios-q', body: 'fin' },
  ],
};

function setup(
  reply: (request: ActionRequest, index: number) => ApiResult<ActionResult> = () => ({
    ok: true,
    value: { id: 'x' },
  }),
) {
  const sent: ActionRequest[] = [];
  const waits: number[] = [];
  const states = initialSteps(SCENARIO);
  const seen: string[] = [];
  const controller = new AbortController();
  const ports: RunPorts = {
    act: async (request) => {
      sent.push(request);
      return reply(request, sent.length - 1);
    },
    wait: async (ms) => void waits.push(ms),
    values: { runId: 'run-1', uuid: () => 'u', now: () => new Date(0) },
    onStep: (index, state) => {
      states[index] = state;
      seen.push(`${index}:${state.status}`);
    },
  };
  const run = (nodes = NODES) =>
    runSteps(planScenario(SCENARIO, nodes).steps, ports, controller.signal);
  return { sent, waits, states, seen, controller, ports, run };
}

describe('planScenario', () => {
  it('está listo si todos los destinos existen', () => {
    expect(planScenario(SCENARIO, NODES).ready).toBe(true);
    const missing = planScenario(SCENARIO, [NODES[0]!]);
    expect(missing.ready).toBe(false);
    expect(missing.steps.map((s) => s.target.ok)).toEqual([true, false, false]);
  });
});

describe('runSteps', () => {
  it('lanza los pasos en orden, con la misma correlación y sus esperas', async () => {
    const t = setup();
    expect(await t.run()).toBe('done');
    expect(t.sent).toEqual([
      { action: 'sns-publish', target: TOPIC, body: '{"traceId":"run-1"}' },
      { action: 'sqs-send', target: QUEUE, body: 'run-1' },
      { action: 'sqs-send', target: QUEUE, body: 'fin' },
    ]);
    expect(t.waits).toEqual([500]);
    expect(t.seen).toEqual([
      '0:running',
      '0:done',
      '1:waiting',
      '1:running',
      '1:done',
      '2:running',
      '2:done',
    ]);
  });

  it('se para en el primer fallo y dice por qué', async () => {
    const t = setup((_r, i) =>
      i === 1
        ? { ok: false, message: 'Ya hay una acción en curso' }
        : { ok: true, value: { id: 'x' } },
    );
    expect(await t.run()).toBe('failed');
    expect(t.sent).toHaveLength(2);
    expect(t.states).toEqual([
      { status: 'done' },
      { status: 'failed', message: 'Ya hay una acción en curso' },
      { status: 'stopped' },
    ]);
  });

  it('una Lambda que falla cuenta como fallo, con su error recortado', async () => {
    const t = setup(() => ({
      ok: true,
      value: { id: 'x', failed: true, output: 'e'.repeat(500) },
    }));
    expect(await t.run()).toBe('failed');
    expect(t.states[0]!.message).toMatch(/^La función ha fallado: e{200}…$/);
    expect(t.sent).toHaveLength(1);
  });

  it('un destino que ya no está no se lanza', async () => {
    const t = setup();
    expect(await t.run([NODES[0]!])).toBe('failed');
    expect(t.sent).toHaveLength(1);
    expect(t.states[1]).toEqual({ status: 'failed', message: 'No hay ninguna cola «envios-q»' });
  });

  it('al detener durante una acción, esa termina y no se lanza la siguiente', async () => {
    const t = setup(() => {
      t.controller.abort();
      return { ok: true, value: { id: 'x' } };
    });
    expect(await t.run()).toBe('stopped');
    expect(t.sent).toHaveLength(1);
    expect(t.states.map((s) => s.status)).toEqual(['done', 'stopped', 'stopped']);
  });

  it('al detener durante una espera, no se lanza el paso que esperaba', async () => {
    const t = setup();
    t.ports.wait = async () => t.controller.abort();
    expect(await t.run()).toBe('stopped');
    expect(t.states.map((s) => s.status)).toEqual(['done', 'stopped', 'stopped']);
  });
});

describe('runStepApi', () => {
  it('manda la acción con la conexión en la que se lanzó', async () => {
    let body: unknown;
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ id: 'x' }));
    }) as typeof fetch;
    const connection = { endpoint: 'http://localhost:4570', region: 'sa-east-1' };
    const action = { action: 'sqs-send', target: QUEUE, body: 'x' } as const;
    expect(await runStepApi(action, connection, fetchFn)).toEqual({ ok: true, value: { id: 'x' } });
    expect(body).toEqual({ ...action, connection });
  });
});

describe('abortableWait', () => {
  it('termina en cuanto se detiene', async () => {
    const controller = new AbortController();
    const waiting = abortableWait(60_000, controller.signal);
    controller.abort();
    await waiting;
    await abortableWait(60_000, controller.signal);
  });
});

describe('runSummary', () => {
  const of = (...statuses: StepState['status'][]) =>
    runSummary(statuses.map((status) => ({ status })));

  it.each([
    [['pending', 'pending'], 'Lanzando 2 pasos…'],
    [['running', 'pending'], 'Paso 1 de 2…'],
    [['done', 'pending'], 'Lanzando 2 pasos…'],
    [['done', 'waiting'], 'Paso 2 de 2…'],
    [['done', 'done'], 'Lanzado entero.'],
    [['failed', 'stopped'], 'Ha fallado el paso 1 de 2.'],
    [['done', 'stopped'], 'Detenido: 1 de 2 pasos lanzados.'],
  ] as [StepState['status'][], string][])('%j → %s', (statuses, text) =>
    expect(of(...statuses)).toBe(text),
  );
});
