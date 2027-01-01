import { describe, expect, it } from 'vitest';
import type { GraphNode } from './model.js';
import { parseProjectConfig } from './projectConfig.js';
import {
  fillTemplate,
  MAX_STEP_WAIT_MS,
  resolveTarget,
  SavedScenario,
  SavedScenarios,
  ScenarioAction,
  stepRequest,
  type TemplateValues,
} from './savedScenario.js';

const TOPIC = 'arn:aws:sns:sa-east-1:210987654321:envios';
const QUEUE = 'arn:aws:sqs:sa-east-1:210987654321:envios';

function values(): TemplateValues {
  let n = 0;
  return {
    runId: 'run-1',
    uuid: () => `uuid-${++n}`,
    now: () => new Date('2027-01-01T10:00:00.000Z'),
  };
}

describe('fillTemplate', () => {
  it('runId se repite y uuid es nuevo cada vez', () => {
    expect(fillTemplate('{{runId}} {{uuid}} {{ uuid }} {{runId}}', values())).toBe(
      'run-1 uuid-1 uuid-2 run-1',
    );
  });

  it('now es la hora en ISO', () => {
    expect(fillTemplate('{{now}}', values())).toBe('2027-01-01T10:00:00.000Z');
  });

  it('deja como está lo que no es una plantilla de Pulse', () => {
    expect(fillTemplate('{{cliente}} {runId} {{}}', values())).toBe('{{cliente}} {runId} {{}}');
  });
});

describe('stepRequest', () => {
  it('pasa el JSON del fichero a texto y rellena también lo anidado', () => {
    const step = ScenarioAction.parse({
      action: 'sns-publish',
      target: 'envios',
      body: { id: 'e-{{runId}}', meta: { traceId: '{{runId}}' } },
    });
    expect(stepRequest(step, TOPIC, values())).toEqual({
      ok: true,
      request: {
        action: 'sns-publish',
        target: TOPIC,
        body: '{"id":"e-run-1","meta":{"traceId":"run-1"}}',
      },
    });
  });

  it('un texto se envía tal cual', () => {
    const step = ScenarioAction.parse({ action: 'sqs-send', target: 'q', body: 'hola {{runId}}' });
    expect(stepRequest(step, QUEUE, values())).toMatchObject({ request: { body: 'hola run-1' } });
  });

  it('rellena el grupo, el evento y la clave', () => {
    const fifo = ScenarioAction.parse({
      action: 'sqs-send',
      target: 'q.fifo',
      body: 'x',
      groupId: '{{runId}}',
    });
    expect(stepRequest(fifo, `${QUEUE}.fifo`, values())).toMatchObject({
      request: { groupId: 'run-1' },
    });
    const event = ScenarioAction.parse({
      action: 'events-put',
      target: 'default',
      source: 'envios.app',
      detailType: 'Envío creado',
      detail: { id: '{{uuid}}' },
    });
    expect(stepRequest(event, 'arn:bus', values())).toMatchObject({
      request: { source: 'envios.app', detail: '{"id":"uuid-1"}' },
    });
  });

  it.each([
    [{ total: 3 }, 'application/json'],
    ['solo texto', 'text/plain'],
  ])('el objeto %j se sube como %s', (body, contentType) => {
    const step = ScenarioAction.parse({
      action: 's3-put',
      target: 'b',
      key: 'r/{{runId}}.json',
      body,
    });
    expect(stepRequest(step, 'arn:aws:s3:::b', values())).toMatchObject({
      request: { key: 'r/run-1.json', contentType },
    });
  });

  it('vuelve a comprobar las reglas con el destino de verdad', () => {
    // Por el nombre no se sabe que es FIFO si se escribió mal; por el ARN, sí.
    const step = ScenarioAction.parse({ action: 'sqs-send', target: 'q', body: 'x' });
    expect(stepRequest(step, `${QUEUE}.fifo`, values())).toEqual({
      ok: false,
      message: 'Un destino FIFO necesita un grupo de mensajes',
    });
  });
});

describe('ScenarioAction', () => {
  it.each([
    ['FIFO sin grupo', { action: 'sqs-send', target: 'q.fifo', body: 'x' }],
    ['mensaje vacío', { action: 'sqs-send', target: 'q', body: '' }],
    ['entrada que no es JSON', { action: 'lambda-invoke', target: 'f', payload: 'hola' }],
    [
      'origen de AWS',
      { action: 'events-put', target: 'b', source: 'aws.s3', detailType: 'x', detail: {} },
    ],
    [
      'detalle que no es un objeto',
      { action: 'events-put', target: 'b', source: 'a', detailType: 'x', detail: [1] },
    ],
    ['acción que no existe', { action: 'sqs-purge', target: 'q' }],
    ['campo de más', { action: 'sqs-send', target: 'q', body: 'x', payload: '{}' }],
    ['espera larga', { action: 'sqs-send', target: 'q', body: 'x', waitMs: MAX_STEP_WAIT_MS + 1 }],
    ['espera negativa', { action: 'sqs-send', target: 'q', body: 'x', waitMs: -1 }],
  ])('rechaza: %s', (_what, step) => expect(ScenarioAction.safeParse(step).success).toBe(false));
});

describe('SavedScenario', () => {
  const step = { action: 'sqs-send', target: 'q', body: 'x' };

  it('pide nombre y de 1 a 20 pasos', () => {
    const of = (n: number) => ({ name: 'a', steps: Array.from({ length: n }, () => step) });
    expect(SavedScenario.safeParse(of(0)).success).toBe(false);
    expect(SavedScenario.safeParse(of(20)).success).toBe(true);
    expect(SavedScenario.safeParse(of(21)).success).toBe(false);
    expect(SavedScenario.safeParse({ name: '  ', steps: [step] }).success).toBe(false);
  });

  it('no admite dos con el mismo nombre, aunque cambien los espacios', () => {
    const list = [
      { name: 'Envío', steps: [step] },
      { name: ' Envío ', steps: [step] },
    ];
    expect(SavedScenarios.safeParse(list).success).toBe(false);
  });

  it('en pulse.config.json, el error dice qué paso falla', () => {
    const text = JSON.stringify({
      scenarios: [
        { name: 'a', steps: [step, { action: 'sqs-send', target: 'q.fifo', body: 'x' }] },
      ],
    });
    expect(parseProjectConfig(text)).toEqual({
      ok: false,
      error:
        'pulse.config.json (scenarios.0.steps.1): Un destino FIFO necesita un grupo de mensajes',
    });
  });
});

describe('resolveTarget', () => {
  const nodes: GraphNode[] = [
    { id: TOPIC, kind: 'topic', label: 'envios' },
    { id: QUEUE, kind: 'queue', label: 'envios' },
    { id: 'arn:1:repe', kind: 'queue', label: 'repe' },
    { id: 'arn:2:repe', kind: 'queue', label: 'repe' },
  ];

  it('el tipo de la acción decide entre un tópico y una cola con el mismo nombre', () => {
    expect(resolveTarget({ action: 'sns-publish', target: 'envios' }, nodes)).toMatchObject({
      id: TOPIC,
    });
    expect(resolveTarget({ action: 'sqs-send', target: 'envios' }, nodes)).toMatchObject({
      id: QUEUE,
    });
  });

  it('acepta el ARN, también cuando el nombre se repite', () => {
    expect(resolveTarget({ action: 'sqs-send', target: 'arn:2:repe' }, nodes)).toEqual({
      ok: true,
      id: 'arn:2:repe',
      label: 'repe',
    });
  });

  it('no adivina entre dos recursos con el mismo nombre', () => {
    expect(resolveTarget({ action: 'sqs-send', target: 'repe' }, nodes)).toEqual({
      ok: false,
      message: 'Hay varios recursos llamados «repe»: usa su ARN',
    });
  });

  it('dice qué falta', () => {
    expect(resolveTarget({ action: 'lambda-invoke', target: 'envios' }, nodes)).toEqual({
      ok: false,
      message: 'No hay ninguna Lambda «envios»',
    });
  });
});
