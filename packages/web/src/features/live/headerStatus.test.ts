import type { Topology } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { headerStatus } from './headerStatus.js';

const CONNECTION = { endpoint: 'http://localhost:4566', region: 'us-east-1' };
const TOPOLOGY: Topology = {
  graph: { nodes: [], edges: [] },
  issues: [],
  discoveredAt: '2026-12-08T10:00:00.000Z',
};
const discovered = { topology: TOPOLOGY, loading: false, error: null };

describe('headerStatus', () => {
  it('con el canal abierto cuenta lo descubierto', () => {
    expect(headerStatus(discovered, CONNECTION, 'open')).toEqual({
      tone: 'ok',
      text: 'Arquitectura descubierta en localhost:4566',
    });
  });

  it('mientras el canal se abre por primera vez no se adelanta', () => {
    expect(headerStatus(discovered, CONNECTION, 'connecting').tone).toBe('ok');
  });

  it('si el canal se ha perdido no dice que todo va bien', () => {
    expect(headerStatus(discovered, CONNECTION, 'lost')).toEqual({
      tone: 'err',
      text: 'Sin conexión con el backend · reintentando',
    });
  });

  it('el corte del canal manda sobre un LocalStack que no responde', () => {
    const state = {
      topology: null,
      loading: false,
      error: { kind: 'unreachable' as const, message: '' },
    };
    expect(headerStatus(state, CONNECTION, 'lost').text).toContain('backend');
    expect(headerStatus(state, CONNECTION, 'open').text).toBe('localhost:4566 no responde');
  });

  it('sin canal (sin backend) explica el fallo del descubrimiento', () => {
    const state = {
      topology: null,
      loading: false,
      error: { kind: 'failed' as const, message: '' },
    };
    expect(headerStatus(state, null, 'off')).toEqual({
      tone: 'err',
      text: 'Sin conexión con el backend',
    });
  });

  it('mientras descubre lo dice', () => {
    const state = { topology: null, loading: true, error: null };
    expect(headerStatus(state, CONNECTION, 'connecting')).toEqual({
      tone: 'muted',
      text: 'Descubriendo…',
    });
  });
});
