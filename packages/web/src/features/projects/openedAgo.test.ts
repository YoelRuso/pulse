import { describe, expect, it } from 'vitest';
import { openedAgo } from './openedAgo.js';

const now = new Date('2026-12-09T12:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

describe('openedAgo', () => {
  it('dice cuánto hace, en palabras', () => {
    expect(openedAgo(ago(10_000), now)).toBe('ahora mismo');
    expect(openedAgo(ago(5 * 60_000), now)).toBe('hace 5 minutos');
    expect(openedAgo(ago(3 * 3_600_000), now)).toBe('hace 3 horas');
    expect(openedAgo(ago(26 * 3_600_000), now)).toBe('ayer');
    expect(openedAgo(ago(3 * 86_400_000), now)).toBe('hace 3 días');
  });

  it('pasada una semana, la fecha', () => {
    expect(openedAgo('2026-11-20T12:00:00Z', now)).toMatch(/^el 20 nov/);
    expect(openedAgo('2025-11-20T12:00:00Z', now)).toMatch(/2025$/);
  });

  it('una fecha que no vale no dice nada', () => {
    expect(openedAgo('no es fecha', now)).toBe('');
  });
});
