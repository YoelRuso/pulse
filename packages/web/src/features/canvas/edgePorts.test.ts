import { describe, expect, it } from 'vitest';
import { sideKey, spreadPorts, type PortBox, type PortUse } from './edgePorts.js';

const boxes = new Map<string, PortBox>([['n', { width: 210, height: 58 }]]);

const use = (
  edge: string,
  side: PortUse['side'],
  x: number,
  y: number,
  end: PortUse['end'] = 'to',
): PortUse => ({
  edge,
  end,
  node: 'n',
  side,
  toward: { x, y },
});

describe('spreadPorts', () => {
  it('una sola conexión en un lado libre va al centro', () => {
    expect(spreadPorts([use('a', 'left', 0, 0)], boxes)).toEqual({ a: { from: 0, to: 0 } });
  });

  it('cuatro conexiones por la izquierda se reparten según la altura del otro extremo', () => {
    const uses = [
      use('d', 'left', 0, 400),
      use('a', 'left', 0, 0),
      use('c', 'left', 0, 300),
      use('b', 'left', 0, 100),
    ];
    const r = spreadPorts(uses, boxes);
    const offsets = ['a', 'b', 'c', 'd'].map((id) => r[id]?.to ?? NaN);
    expect(new Set(offsets).size).toBe(4);
    expect([...offsets].sort((x, y) => x - y)).toEqual(offsets);
    expect(offsets[0]).toBe(-(offsets[3] ?? 0));
    expect(offsets[1]).toBe(-(offsets[2] ?? 0));
    for (const o of offsets) expect(Math.abs(o)).toBeLessThanOrEqual(29 - 10);
  });

  it('por arriba y por abajo usa la x del otro extremo y el ancho', () => {
    const r = spreadPorts([use('b', 'top', 500, 0), use('a', 'top', -500, 0)], boxes);
    expect(r.a?.to).toBe(-8);
    expect(r.b?.to).toBe(8);
  });

  it('con el centro ocupado, ninguno vale 0', () => {
    const taken = new Set([sideKey('n', 'bottom')]);
    const uses = [use('a', 'bottom', 0, 0), use('b', 'bottom', 10, 0), use('c', 'bottom', 20, 0)];
    const r = spreadPorts(uses, boxes, taken);
    for (const id of ['a', 'b', 'c']) expect(r[id]?.to).not.toBe(0);
    expect(r.a?.to).toBeLessThan(0);
    expect(r.c?.to).toBeGreaterThan(0);
  });

  it('con el centro ocupado, una sola conexión va a +16', () => {
    const r = spreadPorts([use('a', 'bottom', 0, 0)], boxes, new Set([sideKey('n', 'bottom')]));
    expect(r.a?.to).toBe(16);
  });

  it('la separación máxima es 16 cuando cabe de sobra', () => {
    const r = spreadPorts([use('a', 'bottom', 0, 0), use('b', 'bottom', 10, 0)], boxes);
    expect(r.a?.to).toBe(-8);
    expect(r.b?.to).toBe(8);
  });

  it('el orden no depende del orden de entrada', () => {
    const uses = [
      use('a', 'left', 0, 10),
      use('b', 'left', 0, 10),
      use('c', 'left', 0, 5),
      use('d', 'right', 0, 1, 'from'),
      use('e', 'left', 0, 99),
    ];
    const expected = spreadPorts(uses, boxes);
    const shuffled = [uses[3], uses[4], uses[1], uses[0], uses[2]] as PortUse[];
    expect(spreadPorts(shuffled, boxes)).toEqual(expected);
    expect(spreadPorts([...uses].reverse(), boxes)).toEqual(expected);
  });

  it('salida y llegada de una misma conexión en lados distintos se reparten cada una en su grupo', () => {
    const uses = [
      use('a', 'right', 0, 0, 'from'),
      use('b', 'right', 0, 100, 'from'),
      use('a', 'left', 0, 0, 'to'),
      use('c', 'left', 0, -50, 'to'),
    ];
    const r = spreadPorts(uses, boxes);
    expect(r.a?.from).toBe(-8);
    expect(r.b?.from).toBe(8);
    expect(r.c?.to).toBe(-8);
    expect(r.a?.to).toBe(8);
    expect(r.c?.from).toBe(0);
  });

  it('un recurso sin caja se queda en 0', () => {
    const lone: PortUse = {
      edge: 'x',
      end: 'from',
      node: 'missing',
      side: 'right',
      toward: { x: 0, y: 0 },
    };
    const other: PortUse = { ...lone, edge: 'y', toward: { x: 0, y: 9 } };
    expect(spreadPorts([lone, other], boxes)).toEqual({
      x: { from: 0, to: 0 },
      y: { from: 0, to: 0 },
    });
  });
});
