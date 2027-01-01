import type { GraphNode, SavedScenario, ScenarioAction } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { formFor } from './actionForm.js';
import { buildStep, keepUnchanged, readableContent, scenarioEdits } from './ownScenarios.js';

const QUEUE: GraphNode = {
  id: 'arn:aws:sqs:sa-east-1:1:envios-q',
  kind: 'queue',
  label: 'envios-q',
};
const step = (body: string): ScenarioAction => ({ action: 'sqs-send', target: 'envios-q', body });
const LIST: SavedScenario[] = [
  { name: 'a', steps: [step('1'), step('2'), step('3')] },
  { name: 'b', steps: [step('x')] },
];

describe('readableContent', () => {
  it('pasa a JSON un objeto o una lista, con cualquier espaciado', () => {
    expect(readableContent('{\n  "a b": [1, "c  d"]\n}')).toEqual({ 'a b': [1, 'c  d'] });
  });

  it.each([
    'hola',
    '42',
    'null',
    '{"id": 12345678901234567890}',
    '{"a": 1, "a": 2}',
    '{"total": 1.0}',
    '{"__proto__": {"a": 1}, "b": 2}',
  ])('deja como texto lo que no es un objeto o cambiaría: %s', (text) =>
    expect(readableContent(text)).toBe(text),
  );
});

describe('keepUnchanged', () => {
  it('conserva el objeto de lo que no ha cambiado, aunque cambie de sitio', () => {
    const copy = structuredClone([LIST[1]!, { ...LIST[0]!, name: 'z' }]);
    const next = keepUnchanged(LIST, copy);
    expect(next[0]).toBe(LIST[1]);
    expect(next[1]).toBe(copy[1]);
  });
});

describe('buildStep', () => {
  const spec = formFor(QUEUE)!;

  it('usa el nombre del recurso y el mensaje como JSON', () => {
    expect(buildStep(spec, QUEUE, { body: '{ "id": "{{runId}}" }' }, [QUEUE])).toEqual({
      ok: true,
      step: { action: 'sqs-send', target: 'envios-q', body: { id: '{{runId}}' } },
    });
  });

  it('usa el ARN si hay otra cola con ese nombre', () => {
    const twin = { ...QUEUE, id: 'arn:aws:sqs:sa-east-1:2:envios-q' };
    expect(buildStep(spec, QUEUE, { body: 'x' }, [QUEUE, twin])).toMatchObject({
      step: { target: QUEUE.id },
    });
  });

  it('admite una plantilla en el grupo de una cola FIFO, y dice si falta', () => {
    const fifo: GraphNode = { id: `${QUEUE.id}.fifo`, kind: 'queue', label: 'envios-q.fifo' };
    const fifoSpec = formFor(fifo)!;
    expect(buildStep(fifoSpec, fifo, { body: 'x', groupId: '{{runId}}' }, [fifo])).toMatchObject({
      step: { groupId: '{{runId}}' },
    });
    expect(buildStep(fifoSpec, fifo, { body: 'x', groupId: '' }, [fifo])).toEqual({
      ok: false,
      message: 'Un destino FIFO necesita un grupo de mensajes',
    });
  });

  it('sube un objeto sin el tipo de contenido, que sale al lanzarlo', () => {
    const bucket: GraphNode = { id: 'arn:aws:s3:::b', kind: 'bucket', label: 'b' };
    expect(buildStep(formFor(bucket)!, bucket, { key: 'k', body: 'x' }, [bucket])).toEqual({
      ok: true,
      step: { action: 's3-put', target: 'b', key: 'k', body: 'x' },
    });
  });
});

describe('scenarioEdits', () => {
  const bodies = (edit: ReturnType<typeof scenarioEdits.remove>, name: string) =>
    edit.ok && edit.list.find((s) => s.name === name)?.steps.map((s) => 'body' in s && s.body);

  it('crea con el nombre limpio y no repite uno', () => {
    const created = scenarioEdits.create(LIST, ' c ', step('n'));
    expect(created.ok && created.list.map((s) => s.name)).toEqual(['a', 'b', 'c']);
    expect(scenarioEdits.create(LIST, 'a ', step('n'))).toEqual({
      ok: false,
      message: 'Hay dos escenarios con el mismo nombre',
    });
    expect(scenarioEdits.create(LIST, '  ', step('n'))).toEqual({
      ok: false,
      message: 'Falta el nombre del escenario',
    });
  });

  it('añade al final, hasta 20 pasos', () => {
    expect(bodies(scenarioEdits.append(LIST, 'b', step('y')), 'b')).toEqual(['x', 'y']);
    const full = [{ name: 'a', steps: Array.from({ length: 20 }, () => step('1')) }];
    expect(scenarioEdits.append(full, 'a', step('2'))).toEqual({
      ok: false,
      message: 'Un escenario tiene 20 pasos como mucho',
    });
  });

  it('mueve un paso y en los extremos no hace nada', () => {
    expect(bodies(scenarioEdits.moveStep(LIST, 'a', 0, 1), 'a')).toEqual(['2', '1', '3']);
    expect(bodies(scenarioEdits.moveStep(LIST, 'a', 2, -1), 'a')).toEqual(['1', '3', '2']);
    expect(bodies(scenarioEdits.moveStep(LIST, 'a', 0, -1), 'a')).toEqual(['1', '2', '3']);
    expect(bodies(scenarioEdits.moveStep(LIST, 'a', 2, 1), 'a')).toEqual(['1', '2', '3']);
  });

  it('quita un paso, pero no el último que queda', () => {
    expect(bodies(scenarioEdits.removeStep(LIST, 'a', 1), 'a')).toEqual(['1', '3']);
    expect(scenarioEdits.removeStep(LIST, 'b', 0).ok).toBe(false);
  });

  it('renombra sin pisar otro, y borra', () => {
    expect(scenarioEdits.rename(LIST, 'a', 'b').ok).toBe(false);
    const renamed = scenarioEdits.rename(LIST, 'a', 'z');
    expect(renamed.ok && renamed.list.map((s) => s.name)).toEqual(['z', 'b']);
    const removed = scenarioEdits.remove(LIST, 'a');
    expect(removed.ok && removed.list.map((s) => s.name)).toEqual(['b']);
  });

  it('dice si el escenario ya no está', () => {
    expect(scenarioEdits.append(LIST, 'nada', step('1'))).toEqual({
      ok: false,
      message: 'Ya no existe «nada»',
    });
  });
});
