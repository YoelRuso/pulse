import { describe, expect, it } from 'vitest';
import {
  foldedServiceNote,
  SERVICE_DOT,
  serviceLabel,
  serviceState,
  type ServiceState,
} from './serviceHealth.js';

const API = 'pulse:node/api';

describe('serviceState', () => {
  it('un recurso de LocalStack no tiene estado de servicio', () => {
    expect(serviceState('arn:aws:sqs:us-east-1:000000000000:q', true, undefined)).toBeUndefined();
  });

  it('lo que contesta su URL de salud manda', () => {
    expect(serviceState(API, true, { status: 'up', code: 200 })).toBe('up');
    expect(serviceState(API, true, { status: 'down', code: 503 })).toBe('down');
    expect(serviceState(API, true, { status: 'unreachable' })).toBe('unreachable');
  });

  it('con URL pero sin respuesta todavía, se está comprobando', () => {
    expect(serviceState(API, true, undefined)).toBe('checking');
  });

  it('sin URL de salud, no se comprueba', () => {
    expect(serviceState(API, false, undefined)).toBe('unchecked');
  });
});

describe('serviceLabel', () => {
  it('un servicio que contesta enseña su código', () => {
    expect(serviceLabel('up', 200)).toBe('Responde (200)');
    expect(serviceLabel('down', 503)).toBe('Falla (503)');
  });

  it('sin código, solo el estado', () => {
    expect(serviceLabel('up')).toBe('Responde');
    expect(serviceLabel('down')).toBe('Falla');
  });

  it('uno que no contesta no enseña código, aunque lo traiga', () => {
    expect(serviceLabel('unreachable')).toBe('No responde');
    expect(serviceLabel('unreachable', 504)).toBe('No responde');
  });

  it('distingue el que se está comprobando del que no se comprueba', () => {
    expect(serviceLabel('checking')).toBe('Comprobando…');
    expect(serviceLabel('unchecked')).toBe('Sin comprobar');
  });
});

describe('SERVICE_DOT', () => {
  it('responde, falla y no responde tienen colores distintos, y lo que no se sabe va hueco', () => {
    const answered: ServiceState[] = ['up', 'down', 'unreachable'];
    expect(new Set(answered.map((s) => SERVICE_DOT[s])).size).toBe(3);
    expect(SERVICE_DOT.unchecked).toContain('bg-canvas');
    expect(SERVICE_DOT.checking).toBe(SERVICE_DOT.unchecked);
  });
});

describe('foldedServiceNote', () => {
  it('si todos van bien no avisa', () => {
    expect(foldedServiceNote(0, 0)).toBeUndefined();
  });

  it('cuenta los que fallan', () => {
    expect(foldedServiceNote(1, 0)).toEqual({
      state: 'down',
      text: 'un servicio falla',
      short: 'un servicio falla',
    });
    expect(foldedServiceNote(2, 0)).toEqual({
      state: 'down',
      text: '2 servicios fallan',
      short: '2 servicios fallan',
    });
  });

  it('cuenta los que no responden', () => {
    expect(foldedServiceNote(0, 1)).toEqual({
      state: 'unreachable',
      text: 'un servicio no responde',
      short: 'un servicio no responde',
    });
    expect(foldedServiceNote(0, 3)).toEqual({
      state: 'unreachable',
      text: '3 servicios no responden',
      short: '3 servicios no responden',
    });
  });

  it('un fallo no esconde a los que no responden', () => {
    expect(foldedServiceNote(1, 2)).toEqual({
      state: 'down',
      text: 'un servicio falla y 2 no responden',
      short: '1 falla · 2 no responden',
    });
    expect(foldedServiceNote(2, 1)).toEqual({
      state: 'down',
      text: '2 servicios fallan y 1 no responde',
      short: '2 fallan · 1 no responde',
    });
  });
});
