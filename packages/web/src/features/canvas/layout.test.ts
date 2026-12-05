import { describe, expect, it } from 'vitest';
import { urbanMove } from '../simulation/fixture.js';
import { gridLayout } from './layout.js';

describe('gridLayout', () => {
  it('coloca cada nodo en una posición distinta', () => {
    const positions = gridLayout(urbanMove.graph);
    const keys = new Set(Object.values(positions).map((p) => `${p.x},${p.y}`));
    expect(Object.keys(positions)).toHaveLength(urbanMove.graph.nodes.length);
    expect(keys.size).toBe(urbanMove.graph.nodes.length);
  });

  it('pone las aplicaciones a la izquierda de los buckets', () => {
    const positions = gridLayout(urbanMove.graph);
    expect(positions['app-usr']?.x).toBeLessThan(positions['s3-raw']?.x ?? 0);
  });
});
