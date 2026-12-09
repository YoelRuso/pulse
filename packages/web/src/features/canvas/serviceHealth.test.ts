import { describe, expect, it } from 'vitest';
import { SERVICE_DOT, serviceLabel } from './serviceHealth.js';

describe('serviceLabel', () => {
  it('un servicio que responde enseña su código', () => {
    expect(serviceLabel({ status: 'up', code: 200 })).toBe('Responde (200)');
  });

  it('uno que falla enseña su código', () => {
    expect(serviceLabel({ status: 'down', code: 503 })).toBe('Falla (503)');
  });

  it('uno que falla sin código solo dice Falla', () => {
    expect(serviceLabel({ status: 'down' })).toBe('Falla');
  });

  it('uno sin código que responde solo dice Responde', () => {
    expect(serviceLabel({ status: 'up' })).toBe('Responde');
  });

  it('uno que no contesta dice No responde, aunque traiga código', () => {
    expect(serviceLabel({ status: 'unreachable' })).toBe('No responde');
    expect(serviceLabel({ status: 'unreachable', code: 504 })).toBe('No responde');
  });
});

describe('SERVICE_DOT', () => {
  it('tiene un color distinto para cada estado', () => {
    expect(new Set(Object.values(SERVICE_DOT)).size).toBe(3);
  });
});
