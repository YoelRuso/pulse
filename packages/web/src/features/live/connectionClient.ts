// Conexión con LocalStack a través del backend (ADR 0007). Todo lo que llega se valida.
import { ApiError, Connection, LocalStackHealth } from '@pulse/shared';

/** Lo único que se usa de un esquema de `@pulse/shared`: validar. */
interface Schema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

export type ApiResult<T> = { ok: true; value: T } | { ok: false; message: string };

const BACKEND_MISSING = 'No se puede hablar con el backend de Pulse.';

async function request<T>(
  schema: Schema<T>,
  url: string,
  init: RequestInit = {},
  fetchFn: typeof fetch = fetch,
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetchFn(url, init);
  } catch {
    return { ok: false, message: BACKEND_MISSING };
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = ApiError.safeParse(body);
    return { ok: false, message: error.success ? error.data.error : BACKEND_MISSING };
  }
  const parsed = schema.safeParse(body);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, message: 'El backend ha respondido algo que no se entiende.' };
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const connectionApi = {
  get: (fetchFn?: typeof fetch) => request(Connection, '/api/connection', {}, fetchFn),
  put: (connection: Connection, fetchFn?: typeof fetch) =>
    request(Connection, '/api/connection', json('PUT', connection), fetchFn),
  test: (endpoint: string, fetchFn?: typeof fetch) =>
    request(LocalStackHealth, '/api/connection/test', json('POST', { endpoint }), fetchFn),
  detect: (fetchFn?: typeof fetch) =>
    request(LocalStackHealth.array(), '/api/connection/detect', {}, fetchFn),
};

export const sameConnection = (a: Connection, b: Connection) =>
  a.endpoint === b.endpoint && a.region === b.region;
