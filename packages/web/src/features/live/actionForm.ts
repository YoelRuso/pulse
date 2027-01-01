// Lógica pura de las acciones del detalle en vivo (ADR 0009): qué formulario toca a cada tipo de
// recurso, cómo se convierte en la petición al backend y qué se recuerda de cada recurso para
// repetir pruebas.
import { ActionRequest, ActionResult, isFifo, type GraphNode } from '@pulse/shared';
import { apiRequest, jsonInit } from './connectionClient.js';

export interface FieldSpec {
  name: string;
  label: string;
  initial: string;
  multiline?: boolean;
  /** `required`: tiene que ser JSON; `optional`: se avisa si no lo es, pero vale. */
  json?: 'required' | 'optional';
}

export interface FormSpec {
  action: ActionRequest['action'];
  title: string;
  /** Texto del botón. */
  verb: string;
  /** Lo que se dice cuando sale bien, delante del id. */
  done: string;
  fields: FieldSpec[];
}

const EXAMPLE = '{\n  "mensaje": "hola desde Pulse"\n}';

const message: FieldSpec = {
  name: 'body',
  label: 'Mensaje',
  initial: EXAMPLE,
  multiline: true,
  json: 'optional',
};
const group: FieldSpec = { name: 'groupId', label: 'Grupo de mensajes (FIFO)', initial: '' };

/** El formulario de un recurso, o `null` si en este nivel no se le puede lanzar nada. */
export function formFor(node: Pick<GraphNode, 'id' | 'kind'>): FormSpec | null {
  const fifoFields = isFifo(node.id) ? [message, group] : [message];
  switch (node.kind) {
    case 'topic':
      return {
        action: 'sns-publish',
        title: 'Publicar un mensaje',
        verb: 'Publicar',
        done: 'Publicado',
        fields: fifoFields,
      };
    case 'queue':
      return {
        action: 'sqs-send',
        title: 'Enviar un mensaje',
        verb: 'Enviar',
        done: 'Enviado',
        fields: fifoFields,
      };
    case 'lambda':
      return {
        action: 'lambda-invoke',
        title: 'Invocar la función',
        verb: 'Invocar',
        done: 'Invocada',
        fields: [
          { name: 'payload', label: 'Entrada', initial: '{}', multiline: true, json: 'required' },
        ],
      };
    case 'eventbus':
      return {
        action: 'events-put',
        title: 'Poner un evento',
        verb: 'Enviar evento',
        done: 'Evento enviado',
        fields: [
          { name: 'source', label: 'Origen (source)', initial: 'pulse.pruebas' },
          { name: 'detailType', label: 'Tipo (detail-type)', initial: 'Prueba desde Pulse' },
          { name: 'detail', label: 'Detalle', initial: EXAMPLE, multiline: true, json: 'required' },
        ],
      };
    case 'bucket':
      return {
        action: 's3-put',
        title: 'Subir un objeto',
        verb: 'Subir',
        done: 'Subido',
        fields: [
          { name: 'key', label: 'Clave', initial: 'pulse/prueba.json' },
          { ...message, label: 'Contenido' },
        ],
      };
    default:
      return null;
  }
}

/** JSON, texto o nada. */
export function bodyKind(text: string): 'empty' | 'json' | 'text' {
  if (text.trim() === '') return 'empty';
  try {
    JSON.parse(text);
    return 'json';
  } catch {
    return 'text';
  }
}

/** La ayuda bajo un campo JSON según lo escrito. */
export function jsonHint(text: string, mode: 'required' | 'optional'): string {
  const kind = bodyKind(text);
  if (kind === 'empty') return 'Escribe el contenido.';
  if (kind === 'json') return 'JSON válido.';
  return mode === 'required'
    ? 'Tiene que ser JSON.'
    : 'No es JSON: se enviará tal cual, como texto.';
}

export type Values = Record<string, string>;

export const initialValues = (spec: FormSpec): Values =>
  Object.fromEntries(spec.fields.map((f) => [f.name, f.initial]));

export type Built = { ok: true; request: ActionRequest } | { ok: false; message: string };

const v = (values: Values, name: string) => values[name] ?? '';

/** Los datos de la acción tal como están en el formulario, sin validar. */
export function formFields(spec: FormSpec, values: Values): Record<string, unknown> {
  switch (spec.action) {
    case 'sns-publish':
    case 'sqs-send': {
      const groupId = v(values, 'groupId').trim();
      return { body: v(values, 'body'), ...(groupId === '' ? {} : { groupId }) };
    }
    case 'lambda-invoke':
      return { payload: v(values, 'payload') };
    case 'events-put':
      return {
        source: v(values, 'source').trim(),
        detailType: v(values, 'detailType'),
        detail: v(values, 'detail'),
      };
    case 's3-put':
      return { key: v(values, 'key'), body: v(values, 'body') };
  }
}

/** La petición del formulario, validada con el mismo esquema que usa el backend. */
export function buildAction(spec: FormSpec, target: string, values: Values): Built {
  const contentType = bodyKind(v(values, 'body')) === 'json' ? 'application/json' : 'text/plain';
  const parsed = ActionRequest.safeParse({
    action: spec.action,
    target,
    ...formFields(spec, values),
    ...(spec.action === 's3-put' ? { contentType } : {}),
  });
  return parsed.success
    ? { ok: true, request: parsed.data }
    : { ok: false, message: parsed.error.issues[0]?.message ?? 'Acción no válida' };
}

export const runActionApi = (request: ActionRequest, fetchFn?: typeof fetch) =>
  apiRequest(ActionResult, '/api/actions/run', jsonInit('POST', request), fetchFn);

const DRAFT_PREFIX = 'pulse.action-draft:';

/**
 * Lo último escrito para un recurso, campo a campo. Lo que no se entiende se ignora, y sin
 * `localStorage` (navegación privada, lleno) se empieza con el ejemplo.
 */
export function loadDraft(
  id: string,
  spec: FormSpec,
  storage: Pick<Storage, 'getItem'> = localStorage,
): Values {
  const values = initialValues(spec);
  try {
    const stored: unknown = JSON.parse(storage.getItem(DRAFT_PREFIX + id) ?? 'null');
    if (typeof stored !== 'object' || stored === null) return values;
    for (const field of spec.fields) {
      const value = (stored as Record<string, unknown>)[field.name];
      if (typeof value === 'string') values[field.name] = value;
    }
  } catch {
    // Solo es una comodidad.
  }
  return values;
}

export function saveDraft(
  id: string,
  values: Values,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  try {
    storage.setItem(DRAFT_PREFIX + id, JSON.stringify(values));
  } catch {
    // Solo es una comodidad.
  }
}
