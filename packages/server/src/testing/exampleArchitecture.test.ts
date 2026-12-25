import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ranExampleScript } from './exampleArchitecture.js';

const script = (name: string, state = 'SUCCESSFUL') => ({ stage: 'READY', name, state });
const DEMO = '01-demo-architecture.sh';

describe('ranExampleScript', () => {
  it('reconoce el LocalStack de Pulse', () => {
    expect(ranExampleScript({ completed: true, scripts: [script(DEMO)] })).toBe(true);
  });

  it('descarta el de otro proyecto, con sus scripts o sin ninguno', () => {
    expect(ranExampleScript({ completed: true, scripts: [] })).toBe(false);
    expect(ranExampleScript({ completed: true, scripts: [script('init-aws.sh')] })).toBe(false);
  });

  it('descarta el que aún está arrancando', () => {
    expect(ranExampleScript({ completed: false, scripts: [script(DEMO, 'RUNNING')] })).toBe(false);
  });

  it('acepta el de Pulse aunque su script fallara: las pruebas tienen que decirlo', () => {
    expect(ranExampleScript({ completed: true, scripts: [script(DEMO, 'ERROR')] })).toBe(true);
  });

  it('descarta una respuesta que no conoce', () => {
    expect(ranExampleScript('ok')).toBe(false);
  });

  it('el script que busca existe: si se renombra, las pruebas de integración no correrían nunca', () => {
    const url = new URL(`../../../../infra/localstack/init/${DEMO}`, import.meta.url);
    expect(existsSync(url)).toBe(true);
  });
});
