import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('usa valores por defecto locales', () => {
    expect(loadConfig({})).toEqual({
      endpoint: 'http://localhost:4566',
      region: 'us-east-1',
      port: 4700,
    });
  });

  it('rechaza un endpoint que no es local', () => {
    expect(() => loadConfig({ PULSE_ENDPOINT: 'https://sqs.us-east-1.amazonaws.com' })).toThrow(
      /LocalStack local/,
    );
  });
});
