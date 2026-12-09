// Esquema JSON de `pulse.config.json`, sacado del esquema Zod para que no se separen. Lo usan el
// script que lo escribe (`pnpm --filter @pulse/shared schema`) y la prueba que lo vigila.
import { z } from 'zod';
import { ProjectConfig } from './projectConfig.js';

/** Dónde se versiona, desde la raíz del repositorio. */
export const PROJECT_CONFIG_SCHEMA_PATH = 'docs/pulse.config.schema.json';

/** URL que se pone en `$schema` del fichero para que el editor lo complete. */
export const PROJECT_CONFIG_SCHEMA_URL = `https://raw.githubusercontent.com/YoelRuso/pulse/main/${PROJECT_CONFIG_SCHEMA_PATH}`;

export function projectConfigJsonSchema(): Record<string, unknown> {
  return {
    ...z.toJSONSchema(ProjectConfig, { io: 'input' }),
    $id: PROJECT_CONFIG_SCHEMA_URL,
    title: 'pulse.config.json',
    description: 'Configuración de Pulse para un proyecto que corre en LocalStack (ADR 0013).',
  };
}
