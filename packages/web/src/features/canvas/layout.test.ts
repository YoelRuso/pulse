import { describe, expect, it } from 'vitest';
import { urbanMove } from '../simulation/fixture.js';
import { gridLayout, routeOf } from './layout.js';

describe('routeOf', () => {
  it('une los tramos de ELK en una sola ruta', () => {
    const route = routeOf({
      id: 'e1',
      sources: ['a:out'],
      targets: ['b:in'],
      sections: [
        {
          id: 's1',
          startPoint: { x: 0, y: 0 },
          bendPoints: [{ x: 50, y: 0 }],
          endPoint: { x: 50, y: 40 },
        },
        { id: 's2', startPoint: { x: 50, y: 40 }, endPoint: { x: 90, y: 40 } },
      ],
    });
    expect(route).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 40 },
      { x: 90, y: 40 },
    ]);
  });

  it('devuelve null si ELK no trazó la conexión', () => {
    expect(routeOf({ id: 'e1', sources: ['a:out'], targets: ['b:in'] })).toBeNull();
  });
});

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
