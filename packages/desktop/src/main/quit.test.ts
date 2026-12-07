import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeWithin } from './quit.js';

describe('closeWithin', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('dice que cerró si el cierre termina a tiempo, aunque falle', async () => {
    await expect(closeWithin(Promise.resolve(), 3000)).resolves.toBe(true);
    await expect(closeWithin(Promise.reject(new Error('x')), 3000)).resolves.toBe(true);
  });

  it('no espera para siempre a un cierre que se cuelga', async () => {
    const result = closeWithin(new Promise(() => undefined), 3000);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(result).resolves.toBe(false);
  });
});
