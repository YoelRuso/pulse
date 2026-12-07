import type { Topology } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { BACKEND_MISSING, fetchTopology } from './topologyClient.js';
import { parseLiveEvent } from './liveEvents.js';
import { INITIAL_TOPOLOGY, topologyReducer } from './topologyState.js';

const TOPOLOGY: Topology = {
  graph: {
    nodes: [{ id: 'arn:aws:sns:us-east-1:1:pedidos', kind: 'topic', label: 'pedidos' }],
    edges: [],
  },
  issues: [],
  discoveredAt: '2026-12-07T10:00:00.000Z',
};

const respond = (status: number, body: unknown): typeof fetch =>
  (async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;

describe('fetchTopology', () => {
  it('devuelve la topología validada', async () => {
    expect(await fetchTopology(undefined, respond(200, TOPOLOGY))).toEqual({
      kind: 'ok',
      topology: TOPOLOGY,
    });
  });

  it('un 503 es LocalStack caído, con el mensaje del backend', async () => {
    const result = await fetchTopology(
      undefined,
      respond(503, { error: 'No se puede conectar con LocalStack en http://localhost:4566' }),
    );
    expect(result).toEqual({
      kind: 'unreachable',
      message: 'No se puede conectar con LocalStack en http://localhost:4566',
    });
  });

  it('sin backend (red caída o 404 de la demo publicada) explica que falta el backend', async () => {
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    expect(await fetchTopology(undefined, offline)).toEqual({
      kind: 'failed',
      message: BACKEND_MISSING,
    });
    expect(await fetchTopology(undefined, respond(404, 'Not Found'))).toEqual({
      kind: 'failed',
      message: BACKEND_MISSING,
    });
  });

  it('rechaza una respuesta que no cumple el esquema', async () => {
    const result = await fetchTopology(undefined, respond(200, { graph: { nodes: 'x' } }));
    expect(result.kind).toBe('failed');
  });

  it('si se cancela, no lo convierte en un fallo', async () => {
    const controller = new AbortController();
    const aborting = (async () => {
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    }) as typeof fetch;
    await expect(fetchTopology(controller.signal, aborting)).rejects.toThrow('Aborted');
  });
});

describe('topologyReducer', () => {
  it('empieza cargando y guarda la topología que llega', () => {
    expect(INITIAL_TOPOLOGY.loading).toBe(true);
    const state = topologyReducer(INITIAL_TOPOLOGY, {
      type: 'done',
      result: { kind: 'ok', topology: TOPOLOGY },
    });
    expect(state).toEqual({ topology: TOPOLOGY, loading: false, error: null });
  });

  it('al volver a descubrir conserva la topología anterior mientras carga', () => {
    const ready = { topology: TOPOLOGY, loading: false, error: null };
    expect(topologyReducer(ready, { type: 'start' })).toEqual({ ...ready, loading: true });
  });

  it('si LocalStack se cae, deja de mostrar la topología anterior', () => {
    const ready = { topology: TOPOLOGY, loading: true, error: null };
    const state = topologyReducer(ready, {
      type: 'done',
      result: { kind: 'unreachable', message: 'caído' },
    });
    expect(state).toEqual({
      topology: null,
      loading: false,
      error: { kind: 'unreachable', message: 'caído' },
    });
  });
});

describe('parseLiveEvent', () => {
  it('acepta un evento válido y descarta lo que no se entiende', () => {
    const stats = { type: 'stats', at: '2026-12-07T10:00:00.000Z', queues: {} };
    expect(parseLiveEvent(JSON.stringify(stats))).toEqual(stats);
    expect(parseLiveEvent('{roto')).toBeNull();
    expect(parseLiveEvent(JSON.stringify({ type: 'stats', queues: 3 }))).toBeNull();
  });
});
