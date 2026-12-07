// Lógica pura del formulario «Enviar mensaje» (ADR 0009): qué acción toca a cada recurso, si el
// texto es JSON y el último mensaje escrito para cada uno, que se recuerda para repetir pruebas.
import { SendRequest, SendResult, type GraphNode, type SendAction } from '@pulse/shared';
import { apiRequest, jsonInit } from './connectionClient.js';

export function actionFor(kind: GraphNode['kind']): SendAction | null {
  if (kind === 'topic') return 'sns-publish';
  if (kind === 'queue') return 'sqs-send';
  return null;
}

export const DEFAULT_BODY = '{\n  "mensaje": "hola desde Pulse"\n}';

/** JSON, texto o nada: SNS y SQS aceptan cualquier texto, pero casi siempre se espera JSON. */
export function bodyKind(text: string): 'empty' | 'json' | 'text' {
  if (text.trim() === '') return 'empty';
  try {
    JSON.parse(text);
    return 'json';
  } catch {
    return 'text';
  }
}

export type Built = { ok: true; request: SendRequest } | { ok: false; message: string };

/** La petición del formulario, validada con el mismo esquema que usa el backend. */
export function buildRequest(action: SendAction, target: string, body: string, groupId: string) {
  const parsed = SendRequest.safeParse({
    action,
    target,
    body,
    ...(groupId.trim() === '' ? {} : { groupId: groupId.trim() }),
  });
  const built: Built = parsed.success
    ? { ok: true, request: parsed.data }
    : { ok: false, message: parsed.error.issues[0]?.message ?? 'Envío no válido' };
  return built;
}

export const sendApi = (request: SendRequest, fetchFn?: typeof fetch) =>
  apiRequest(SendResult, '/api/actions/send', jsonInit('POST', request), fetchFn);

const DRAFT_PREFIX = 'pulse.send-draft:';

/** El último mensaje escrito para un recurso. Sin `localStorage` (privado, lleno) no pasa nada. */
export function loadDraft(id: string, storage: Pick<Storage, 'getItem'> = localStorage): string {
  try {
    return storage.getItem(DRAFT_PREFIX + id) ?? DEFAULT_BODY;
  } catch {
    return DEFAULT_BODY;
  }
}

export function saveDraft(
  id: string,
  body: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  try {
    storage.setItem(DRAFT_PREFIX + id, body);
  } catch {
    // Solo es una comodidad.
  }
}
