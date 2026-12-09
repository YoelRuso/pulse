import { describe, expect, it } from 'vitest';
import { issuesTitle } from './issues.js';

const config = (message: string) => ({ service: 'pulse.config.json', message });

describe('issuesTitle', () => {
  it('nombra los servicios que no se pudieron descubrir, una vez cada uno', () => {
    expect(
      issuesTitle([
        { service: 'lambda', message: 'a' },
        { service: 'lambda', message: 'b' },
        { service: 's3', message: 'c' },
        config('d'),
      ]),
    ).toBe('El grafo está incompleto: no se pudo descubrir lambda, s3.');
  });

  it('con solo avisos del fichero, pide revisarlo', () => {
    expect(issuesTitle([config('a'), config('b')])).toBe(
      'Hay algo que revisar en pulse.config.json.',
    );
  });
});
