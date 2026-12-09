// Salud de los servicios propios de `pulse.config.json` (ADR 0013). Solo un GET a una URL local
// que ya validó `parseLocalUrl`: no se siguen redirecciones y el cuerpo no se lee, así que nada de
// lo que responda el servicio sale de aquí salvo su código HTTP.
import { extraNodeId, type ProjectConfig, type ServiceHealth } from '@pulse/shared';

/** Lo que se espera a un servicio: uno sano contesta antes. */
export const HEALTH_TIMEOUT_MS = 2000;

export type HealthCheck = (url: string) => Promise<ServiceHealth>;

export function httpHealthCheck(
  fetchFn: typeof fetch = fetch,
  timeoutMs = HEALTH_TIMEOUT_MS,
): HealthCheck {
  return async (url) => {
    try {
      const res = await fetchFn(url, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json, text/plain;q=0.9, */*;q=0.1' },
      });
      // No se lee: se suelta para no dejar la conexión ocupada.
      await res.body?.cancel().catch(() => undefined);
      const code = res.status;
      // Una redirección manual llega como 0 (`opaqueredirect`) en el navegador; en Node, con su
      // código 3xx. Ninguna de las dos es un «estoy bien».
      if (code < 100) return { status: 'down' };
      return { status: code >= 200 && code < 300 ? 'up' : 'down', code };
    } catch {
      return { status: 'unreachable' };
    }
  };
}

/** Los servicios propios con URL de salud, por id de nodo. */
export function healthTargets(config: ProjectConfig | null | undefined): [string, string][] {
  return (config?.extraNodes ?? []).flatMap((n) =>
    n.health === undefined ? [] : [[extraNodeId(n.id), n.health] as [string, string]],
  );
}

/** Pregunta a todos a la vez. Nunca falla: un servicio que no contesta es `unreachable`. */
export async function checkServices(
  targets: readonly [string, string][],
  check: HealthCheck,
): Promise<Record<string, ServiceHealth>> {
  const results = await Promise.all(targets.map(async ([id, url]) => [id, await check(url)]));
  return Object.fromEntries(results) as Record<string, ServiceHealth>;
}
