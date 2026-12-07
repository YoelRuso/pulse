// Pide la topología al backend. El navegador nunca habla con LocalStack (principio 5): solo con
// `/api`, y valida lo que recibe como cualquier dato que entra por la red.
import { ApiError, Topology } from '@pulse/shared';

export type TopologyResult =
  | { kind: 'ok'; topology: Topology }
  /** El backend responde, pero LocalStack no (503). */
  | { kind: 'unreachable'; message: string }
  /** No hay backend (la demo web publicada) o responde algo que no se entiende. */
  | { kind: 'failed'; message: string };

export const BACKEND_MISSING = 'No se puede hablar con el backend de Pulse.';

export async function fetchTopology(
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch,
): Promise<TopologyResult> {
  let res: Response;
  try {
    res = await fetchFn('/api/topology', { signal: signal ?? null });
  } catch (error) {
    // Cancelar no es un fallo: lo decide quien llama.
    if (signal?.aborted) throw error;
    return { kind: 'failed', message: BACKEND_MISSING };
  }

  const body: unknown = await res.json().catch(() => null);
  if (res.status === 503) {
    const parsed = ApiError.safeParse(body);
    return {
      kind: 'unreachable',
      message: parsed.success ? parsed.data.error : 'No se puede conectar con LocalStack.',
    };
  }
  if (!res.ok) return { kind: 'failed', message: BACKEND_MISSING };

  const parsed = Topology.safeParse(body);
  return parsed.success
    ? { kind: 'ok', topology: parsed.data }
    : { kind: 'failed', message: 'El backend ha respondido con una topología que no se entiende.' };
}
