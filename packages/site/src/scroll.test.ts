import { describe, expect, it } from 'vitest';
import { frameAt } from './scene/script.js';
import { stillAt, storyTime } from './scroll.js';

describe('storyTime', () => {
  const at = (scroll: number) => storyTime(scroll, 1000, [1500, 3500, 5500], 7500);

  it('va de 0 a una más que las paradas, y siempre avanza', () => {
    expect(at(0)).toBe(0);
    expect(at(-50)).toBe(0);
    expect(at(9000)).toBe(4);
    let before = -1;
    for (let y = 0; y < 7000; y += 50) {
      expect(at(y)).toBeGreaterThanOrEqual(before);
      before = at(y);
    }
  });

  it('una parada empieza con su texto a media pantalla', () => {
    expect(at(1000)).toBe(1);
    expect(at(3000)).toBe(2);
    expect(at(2000)).toBe(1.5);
  });
});

it('con menos movimiento, cada parada enseña su imagen y ningún mensaje a medio camino', () => {
  for (const t of [0, 1.2, 2.9, 3.1, 4.5, 5.5, 6]) expect(frameAt(stillAt(t)).dots).toEqual([]);
  expect(frameAt(stillAt(3.1)).nodes.dlq).toBe('error');
  expect(frameAt(stillAt(4.1)).nodes.invoices).toBe('ok');
});
