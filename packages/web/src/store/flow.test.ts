import type { Hop } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { edgeDimmed, nodeDimmed, useFlowStore } from './flow.js';
import { edgeKey, pathOf } from './trace.js';

const hop = (from: string, to: string): Hop => ({
  from,
  to,
  transport: 'SNS Publish',
  status: 'ok',
  at: '2026-12-07T10:00:00.000Z',
});

describe('atenuación del recorrido', () => {
  const path = pathOf([hop('a', 'b'), hop('b', 'c')]);

  it('sin traza no se atenúa nada, aunque haya recorrido', () => {
    const s = { path, completed: [], inFlight: null };
    expect(nodeDimmed(s, 'x')).toBe(false);
    expect(edgeDimmed(s, edgeKey('x', 'y'))).toBe(false);
  });

  it('con traza se atenúa lo que queda fuera del recorrido', () => {
    const s = { path, completed: [], inFlight: hop('a', 'b') };
    expect(nodeDimmed(s, 'c')).toBe(false);
    expect(nodeDimmed(s, 'x')).toBe(true);
    expect(edgeDimmed(s, edgeKey('b', 'c'))).toBe(false);
    expect(edgeDimmed(s, edgeKey('a', 'c'))).toBe(true);
  });

  it('sin recorrido conocido (en vivo) no se atenúa nada', () => {
    const s = { path: null, completed: [hop('a', 'b')], inFlight: null };
    expect(nodeDimmed(s, 'x')).toBe(false);
  });
});

describe('setLiveStats', () => {
  it('pone los contadores de las colas y borra la traza que hubiera', () => {
    useFlowStore
      .getState()
      .setTrace({ completed: [hop('a', 'b')], inFlight: null, hopDurationMs: 0 });
    useFlowStore.getState().setLiveStats({ q: { visible: 4, inFlight: 1, delayed: 0 } });
    const s = useFlowStore.getState();
    expect(s.completed).toEqual([]);
    expect(s.statsSource).toBe('live');
    expect(s.stats).toEqual({
      q: { received: 0, sent: 0, errors: 0, queued: 4, inFlight: 1, delayed: 0 },
    });
  });
});
