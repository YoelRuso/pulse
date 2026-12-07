// Colas espía a través del backend (ADR 0010). Misma forma de pedir y de explicar errores que
// la conexión: lo que llega se valida y un fallo del backend se convierte en un `Error`.
import { SpyStatus, type SpyRequest } from '@pulse/shared';
import { apiRequest, jsonInit, type ApiResult } from './connectionClient.js';

function unwrap(result: ApiResult<SpyStatus>): SpyStatus {
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

export async function fetchSpies(fetchFn?: typeof fetch): Promise<SpyStatus> {
  return unwrap(await apiRequest(SpyStatus, '/api/spies', {}, fetchFn));
}

/** Enciende o apaga las colas espía. Puede tardar unos segundos: crea o borra recursos. */
export async function setSpies(enabled: boolean, fetchFn?: typeof fetch): Promise<SpyStatus> {
  const body: SpyRequest = { enabled };
  return unwrap(await apiRequest(SpyStatus, '/api/spies', jsonInit('PUT', body), fetchFn));
}
