import { describe, expect, it } from 'vitest';
import { loadConfig, parseLocalEndpoint } from './config.js';

describe('loadConfig', () => {
  it('usa valores por defecto locales', () => {
    expect(loadConfig({})).toEqual({
      endpoint: 'http://localhost:4566',
      region: 'us-east-1',
      port: 4700,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
  });

  it('rechaza un endpoint que no es local', () => {
    expect(() => loadConfig({ PULSE_ENDPOINT: 'https://sqs.us-east-1.amazonaws.com' })).toThrow(
      /LocalStack local/,
    );
  });

  it('usa las credenciales del entorno si las hay', () => {
    const config = loadConfig({ AWS_ACCESS_KEY_ID: 'clave', AWS_SECRET_ACCESS_KEY: 'secreto' });
    expect(config.credentials).toEqual({ accessKeyId: 'clave', secretAccessKey: 'secreto' });
  });

  it('trata las credenciales vacías de la plantilla como ausentes', () => {
    const config = loadConfig({ AWS_ACCESS_KEY_ID: '', AWS_SECRET_ACCESS_KEY: '' });
    expect(config.credentials).toEqual({ accessKeyId: 'test', secretAccessKey: 'test' });
  });
});

describe('parseLocalEndpoint', () => {
  it('devuelve el origen, sin ruta', () => {
    expect(parseLocalEndpoint('http://127.0.0.1:4567/algo?x=1')).toBe('http://127.0.0.1:4567');
  });

  it.each([
    ['https://sqs.us-east-1.amazonaws.com', /local/],
    ['http://usuario:clave@localhost:4566', /usuario/],
    ['file:///etc/passwd', /http/],
    ['no es una url', /URL/],
    ['http://localhost.evil.com:4566', /local/],
  ])('rechaza %s', (value, message) => {
    expect(() => parseLocalEndpoint(value)).toThrow(message);
  });
});
