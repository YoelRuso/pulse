import type { UpdatePhase, UpdateStatus } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { describeUpdate, hasNews } from './aboutText.js';

const status = (phase: UpdatePhase, supported = true): UpdateStatus => ({
  version: '0.10.0',
  supported,
  auto: true,
  phase,
  next: phase === 'idle' || phase === 'current' ? null : { version: '0.10.1', notes: [] },
  percent: 0,
  error: null,
});

describe('describeUpdate', () => {
  it('nombra la versión nueva cuando la hay', () => {
    for (const phase of ['available', 'downloading', 'ready', 'installing'] as const)
      expect(describeUpdate(status(phase))).toContain('0.10.1');
  });

  it('distingue no haber comprobado de no poder actualizarse', () => {
    expect(describeUpdate(status('idle'))).toContain('Aún no');
    expect(describeUpdate(status('idle', false))).toContain('GitHub');
  });
});

it('solo avisa cuando hay algo que hacer', () => {
  const phases = ['idle', 'checking', 'current', 'available', 'downloading', 'ready'] as const;
  expect(phases.filter((p) => hasNews(status(p)))).toEqual(['available', 'ready']);
  expect(hasNews(null)).toBe(false);
});
