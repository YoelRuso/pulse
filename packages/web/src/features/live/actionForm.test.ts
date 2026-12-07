import { describe, expect, it } from 'vitest';
import {
  bodyKind,
  buildAction,
  formFor,
  initialValues,
  jsonHint,
  loadDraft,
  saveDraft,
  type FormSpec,
} from './actionForm.js';

const QUEUE = 'arn:aws:sqs:us-east-1:000000000000:pedidos';
const BUS = 'arn:aws:events:us-east-1:000000000000:event-bus/default';

const spec = (kind: Parameters<typeof formFor>[0]['kind'], id = 'x'): FormSpec => {
  const s = formFor({ id, kind });
  if (!s) throw new Error(`sin formulario para ${kind}`);
  return s;
};

describe('formularios de acción', () => {
  it('cada tipo de recurso tiene su acción, y el resto ninguna', () => {
    expect(formFor({ id: 'x', kind: 'topic' })?.action).toBe('sns-publish');
    expect(formFor({ id: 'x', kind: 'queue' })?.action).toBe('sqs-send');
    expect(formFor({ id: 'x', kind: 'lambda' })?.action).toBe('lambda-invoke');
    expect(formFor({ id: 'x', kind: 'eventbus' })?.action).toBe('events-put');
    expect(formFor({ id: 'x', kind: 'bucket' })?.action).toBe('s3-put');
    expect(formFor({ id: 'x', kind: 'schedule' })).toBeNull();
  });

  it('un destino FIFO pide el grupo', () => {
    const names = (s: FormSpec) => s.fields.map((f) => f.name);
    expect(names(spec('queue', QUEUE))).toEqual(['body']);
    expect(names(spec('queue', `${QUEUE}.fifo`))).toEqual(['body', 'groupId']);
  });

  it('distingue JSON, texto y vacío, y avisa según haga falta JSON o no', () => {
    expect(bodyKind('{"a":1}')).toBe('json');
    expect(bodyKind('hola')).toBe('text');
    expect(bodyKind('  ')).toBe('empty');
    expect(jsonHint('hola', 'optional')).toContain('se enviará tal cual');
    expect(jsonHint('hola', 'required')).toBe('Tiene que ser JSON.');
  });

  it('construye la petición de cada acción y la valida como el backend', () => {
    const queue = spec('queue', QUEUE);
    expect(buildAction(queue, QUEUE, { body: 'x', groupId: '  ' })).toEqual({
      ok: true,
      request: { action: 'sqs-send', target: QUEUE, body: 'x' },
    });
    expect(
      buildAction(spec('queue', `${QUEUE}.fifo`), `${QUEUE}.fifo`, { body: 'x' }),
    ).toMatchObject({
      ok: false,
      message: expect.stringContaining('grupo'),
    });

    const bus = spec('eventbus', BUS);
    expect(buildAction(bus, BUS, initialValues(bus))).toMatchObject({
      ok: true,
      request: { action: 'events-put', source: 'pulse.pruebas' },
    });

    const bucket = spec('bucket');
    expect(buildAction(bucket, 'arn:aws:s3:::b', { key: 'a.txt', body: 'hola' })).toMatchObject({
      ok: true,
      request: { contentType: 'text/plain' },
    });
    expect(buildAction(bucket, 'arn:aws:s3:::b', { key: 'a.json', body: '{}' })).toMatchObject({
      ok: true,
      request: { contentType: 'application/json' },
    });

    expect(buildAction(spec('lambda'), 'f', { payload: 'no json' })).toMatchObject({ ok: false });
  });

  it('recuerda lo último escrito en cada recurso, campo a campo', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    const bus = spec('eventbus', BUS);
    expect(loadDraft(BUS, bus, storage)).toEqual(initialValues(bus));
    saveDraft(BUS, { ...initialValues(bus), source: 'demo.orders' }, storage);
    expect(loadDraft(BUS, bus, storage).source).toBe('demo.orders');

    // Lo guardado que no se entiende, o sin acceso al almacenamiento: el ejemplo.
    data.set(`pulse.action-draft:${BUS}`, '"texto"');
    expect(loadDraft(BUS, bus, storage)).toEqual(initialValues(bus));
    const broken = {
      getItem: () => {
        throw new Error('sin acceso');
      },
    };
    expect(loadDraft(BUS, bus, broken)).toEqual(initialValues(bus));
  });
});
