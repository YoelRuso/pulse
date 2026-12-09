// El esquema JSON de `pulse.config.json` se versiona en docs/ (ADR 0013). La prueba vive aquí y
// no en `shared` porque lee el disco, y `shared` no depende de Node.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROJECT_CONFIG_SCHEMA_PATH, projectConfigJsonSchema } from '@pulse/shared';

describe('esquema JSON de pulse.config.json', () => {
  it('el fichero de docs/ está al día (pnpm --filter @pulse/shared schema)', () => {
    const file = new URL(`../../../../${PROJECT_CONFIG_SCHEMA_PATH}`, import.meta.url);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(projectConfigJsonSchema());
  });

  it('no admite campos desconocidos', () => {
    expect(projectConfigJsonSchema()).toMatchObject({ additionalProperties: false });
  });
});
