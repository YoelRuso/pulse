// Salud de un LocalStack: si responde, su versión y qué servicios tiene activos. Sirve para
// probar una conexión antes de usarla y para buscar LocalStack en los puertos habituales.
import type { LocalStackHealth } from '@pulse/shared';
import { z } from 'zod';

const HealthBody = z.object({
  version: z.string().optional(),
  edition: z.string().optional(),
  services: z.record(z.string(), z.string()).default({}),
});

/** Activo es `running` (ya arrancado) o `available` (arranca con la primera petición). */
const ACTIVE = new Set(['running', 'available']);
/** Techo defensivo: `/_localstack/health` son unos pocos KB. */
const MAX_HEALTH_BYTES = 256 * 1024;

export type Probe = (endpoint: string) => Promise<LocalStackHealth>;

/** `endpoint` ya validado como local por quien llama: aquí no se decide a dónde se conecta. */
export async function probeLocalStack(
  endpoint: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 1500,
): Promise<LocalStackHealth> {
  const down: LocalStackHealth = { endpoint, reachable: false, services: [] };
  try {
    const res = await fetchFn(`${endpoint}/_localstack/health`, {
      // No seguir redirecciones: un servicio local en ese puerto no debe redirigir fuera.
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return down;
    const len = Number(res.headers.get('content-length'));
    if (Number.isFinite(len) && len > MAX_HEALTH_BYTES) return down;
    const text = await res.text();
    if (text.length > MAX_HEALTH_BYTES) return down;
    const parsed = HealthBody.safeParse(JSON.parse(text));
    if (!parsed.success) return down;
    const { version, edition, services } = parsed.data;
    return {
      endpoint,
      reachable: true,
      ...(version ? { version } : {}),
      ...(edition ? { edition } : {}),
      services: Object.entries(services)
        .filter(([, state]) => ACTIVE.has(state))
        .map(([name]) => name)
        .sort(),
    };
  } catch {
    return down;
  }
}

/**
 * Puertos donde se suele publicar LocalStack: el suyo y los siguientes, que es lo habitual al
 * tener dos instancias. Otro puerto se puede escribir a mano.
 */
export const DETECT_ENDPOINTS = [4566, 4567, 4568, 4569, 4570].map((p) => `http://localhost:${p}`);

/** Los LocalStack que responden entre los candidatos, en el mismo orden. */
export async function detectLocalStacks(
  probe: Probe,
  candidates: readonly string[] = DETECT_ENDPOINTS,
): Promise<LocalStackHealth[]> {
  const results = await Promise.all(candidates.map((c) => probe(c)));
  return results.filter((r) => r.reachable);
}
