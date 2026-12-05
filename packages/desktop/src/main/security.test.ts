import { describe, expect, it } from 'vitest';
import { ALLOWED_PERMISSIONS, isAllowedNavigation, isExternalLink } from './security.js';

const origin = 'http://127.0.0.1:53124';

describe('isAllowedNavigation', () => {
  it('permite rutas del propio origen', () => {
    expect(isAllowedNavigation(`${origin}/`, origin)).toBe(true);
    expect(isAllowedNavigation(`${origin}/escenarios?x=1`, origin)).toBe(true);
  });

  it('bloquea otros orígenes, otro puerto y otros esquemas', () => {
    expect(isAllowedNavigation('https://evil.example/', origin)).toBe(false);
    expect(isAllowedNavigation('http://127.0.0.1:4700/', origin)).toBe(false);
    expect(isAllowedNavigation('file:///C:/Windows/System32', origin)).toBe(false);
  });

  it('bloquea URL mal formadas', () => {
    expect(isAllowedNavigation('no es una url', origin)).toBe(false);
  });
});

describe('isExternalLink', () => {
  it('solo abre fuera los enlaces https', () => {
    expect(isExternalLink('https://reactflow.dev')).toBe(true);
    expect(isExternalLink('http://example.com')).toBe(false);
    expect(isExternalLink('file:///C:/evil.exe')).toBe(false);
    expect(isExternalLink('javascript:alert(1)')).toBe(false);
  });
});

describe('ALLOWED_PERMISSIONS', () => {
  it('solo concede escribir en el portapapeles', () => {
    expect([...ALLOWED_PERMISSIONS]).toEqual(['clipboard-sanitized-write']);
  });
});
