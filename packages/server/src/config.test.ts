import { describe, expect, it } from 'vitest';
import { loadConfig, parseLocalEndpoint, parseLocalUrl } from './config.js';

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

describe('parseLocalUrl', () => {
  it('conserva la ruta y la query y quita el fragmento', () => {
    expect(parseLocalUrl('http://127.0.0.1:8081/actuator/health?full=1#arriba')).toBe(
      'http://127.0.0.1:8081/actuator/health?full=1',
    );
  });

  it.each(['http://localhost:3000/health', 'https://localhost/ok', 'http://localstack:4566/x'])(
    'acepta %s',
    (value) => expect(parseLocalUrl(value)).toBe(value),
  );

  it('acepta ::1', () => {
    expect(parseLocalUrl('http://[::1]:9000/h')).toBe('http://[::1]:9000/h');
  });

  it.each([
    ['ftp://localhost/x', 'La URL tiene que ser http o https'],
    ['file:///etc/passwd', 'La URL tiene que ser http o https'],
    ['http://usuario:clave@localhost:8080/h', 'La URL no puede llevar usuario'],
    ['http://usuario@localhost/h', 'La URL no puede llevar usuario'],
    ['https://api.ejemplo.com/health', 'La URL debe apuntar a este equipo, no a "api.ejemplo.com"'],
    ['http://localhost.evil.com/h', 'La URL debe apuntar a este equipo, no a "localhost.evil.com"'],
    ['http://10.0.0.5/h', 'La URL debe apuntar a este equipo, no a "10.0.0.5"'],
    ['no es una url', '"no es una url" no es una URL'],
  ])('rechaza %s', (value, message) => {
    expect(() => parseLocalUrl(value)).toThrow(message);
  });
});

describe('parseLocalEndpoint: mensajes sin cambios', () => {
  it('sigue diciendo «El endpoint» y «un LocalStack local»', () => {
    expect(() => parseLocalEndpoint('https://sqs.us-east-1.amazonaws.com')).toThrow(
      'El endpoint debe apuntar a un LocalStack local, no a "sqs.us-east-1.amazonaws.com"',
    );
    expect(() => parseLocalEndpoint('ftp://localhost')).toThrow(
      'El endpoint tiene que ser http o https',
    );
    expect(() => parseLocalEndpoint('http://u:p@localhost')).toThrow(
      'El endpoint no puede llevar usuario',
    );
  });
});
