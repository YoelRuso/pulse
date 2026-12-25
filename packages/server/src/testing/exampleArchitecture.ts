// Solo para las pruebas de integración: si el LocalStack que hay en marcha es el de Pulse, con la
// arquitectura de ejemplo de `infra/localstack` (ADR 0002). En el puerto por defecto puede estar el
// de otro proyecto, y ahí las pruebas no deben ni fallar ni escribir nada.
import { z } from 'zod';

/** El script de `infra/localstack/init` que crea la arquitectura. */
const SCRIPT = '01-demo-architecture.sh';

/** Lo que responde `/_localstack/init/ready`. */
const readySchema = z.object({
  completed: z.boolean(),
  scripts: z.array(z.object({ name: z.string() })),
});

/**
 * Si LocalStack ha terminado de arrancar con el script de Pulse. No mira si el script acabó bien: si
 * falló, las pruebas tienen que correr y decirlo.
 */
export function ranExampleScript(ready: unknown): boolean {
  const parsed = readySchema.safeParse(ready);
  return (
    parsed.success && parsed.data.completed && parsed.data.scripts.some((s) => s.name === SCRIPT)
  );
}

export async function exampleArchitectureIsUp(endpoint: string): Promise<boolean> {
  try {
    const res = await fetch(`${endpoint}/_localstack/init/ready`, {
      signal: AbortSignal.timeout(1000),
    });
    return res.ok && ranExampleScript(await res.json());
  } catch {
    return false;
  }
}
