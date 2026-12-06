import { describe, expect, it } from 'vitest';
import { findJumps, roundedPath, routeMidpoint, snapRoute } from './edgePath.js';

describe('roundedPath', () => {
  it('traza una recta sin quiebres', () => {
    expect(
      roundedPath([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ]),
    ).toBe('M 0 0 L 100 0');
  });

  it('redondea cada esquina con el radio pedido', () => {
    const path = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 50 },
      ],
      { radius: 8 },
    );
    expect(path).toBe('M 0 0 L 92 0 Q 100 0 100 8 L 100 50');
  });

  it('reduce el radio cuando el tramo es corto', () => {
    const path = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 6 },
        { x: 200, y: 6 },
      ],
      { radius: 8 },
    );
    // Tramo vertical de 6 px: cada esquina usa como mucho 3 px para no pisarse.
    expect(path).toBe('M 0 0 L 97 0 Q 100 0 100 3 L 100 3 Q 100 6 103 6 L 200 6');
  });

  it('salta por encima de un cruce, hacia arriba en los dos sentidos', () => {
    const right = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      { jumps: [{ x: 50, y: 0 }] },
    );
    expect(right).toBe('M 0 0 L 45 0 A 5 5 0 0 1 55 0 L 100 0');
    const left = roundedPath(
      [
        { x: 100, y: 0 },
        { x: 0, y: 0 },
      ],
      { jumps: [{ x: 50, y: 0 }] },
    );
    expect(left).toBe('M 100 0 L 55 0 A 5 5 0 0 0 45 0 L 0 0');
  });

  it('no salta en los tramos verticales ni junto a una esquina', () => {
    const path = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
      {
        radius: 8,
        jumps: [
          { x: 90, y: 0 },
          { x: 100, y: 50 },
        ],
      },
    );
    expect(path).not.toContain(' A ');
  });

  it('no dibuja nada sin puntos', () => {
    expect(roundedPath([])).toBe('');
  });
});

describe('routeMidpoint', () => {
  it('da la mitad del recorrido, no la de los extremos', () => {
    const middle = routeMidpoint([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
    expect(middle).toEqual({ x: 100, y: 0 });
  });
});

describe('snapRoute', () => {
  const route = [
    { x: 210, y: 29 },
    { x: 260, y: 29 },
    { x: 260, y: 120 },
    { x: 320, y: 120 },
  ];

  it('lleva los extremos a los puntos de conexión de React Flow', () => {
    const snapped = snapRoute(route, { x: 214, y: 29 }, { x: 316, y: 120 });
    expect(snapped).toEqual([
      { x: 214, y: 29 },
      { x: 260, y: 29 },
      { x: 260, y: 120 },
      { x: 316, y: 120 },
    ]);
  });

  it('descarta la ruta si un nodo se ha movido', () => {
    expect(snapRoute(route, { x: 214, y: 29 }, { x: 500, y: 300 })).toBeNull();
  });

  it('descarta una ruta sin dos puntos', () => {
    expect(snapRoute([{ x: 0, y: 0 }], { x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull();
  });
});

describe('findJumps', () => {
  it('marca el cruce en la conexión horizontal', () => {
    const jumps = findJumps({
      h: [
        { x: 0, y: 50 },
        { x: 200, y: 50 },
      ],
      v: [
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
    });
    expect(jumps).toEqual({ h: [{ x: 100, y: 50 }] });
  });

  it('no confunde una unión con un cruce', () => {
    // Dos conexiones que llegan al mismo punto: comparten el final, no se cruzan.
    const jumps = findJumps({
      a: [
        { x: 0, y: 50 },
        { x: 200, y: 50 },
      ],
      b: [
        { x: 100, y: 0 },
        { x: 100, y: 50 },
        { x: 200, y: 50 },
      ],
    });
    expect(jumps).toEqual({});
  });
});
