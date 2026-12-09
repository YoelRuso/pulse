// Escribe el esquema JSON de `pulse.config.json` en docs/ a partir del esquema Zod (ADR 0013).
// Una prueba comprueba que el fichero versionado sigue igual que el que sale de aquí.
import { writeFileSync } from 'node:fs';
import { projectConfigJsonSchema, PROJECT_CONFIG_SCHEMA_PATH } from '../src/projectConfigSchema.js';

const target = new URL(`../../../${PROJECT_CONFIG_SCHEMA_PATH}`, import.meta.url);
writeFileSync(target, `${JSON.stringify(projectConfigJsonSchema(), null, 2)}\n`);
console.log(`Escrito ${PROJECT_CONFIG_SCHEMA_PATH}`);
