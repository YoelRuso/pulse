import { describe, expect, it } from 'vitest';
import { editableRoute, fitRoute, moveSegment, routeSides, segmentHandles } from './editRoute.js';

const z = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 200 },
  { x: 300, y: 200 },
];

describe('editableRoute', () => {
  it('parte una conexión recta en escalera por la mitad', () => {
    expect(
      editableRoute([
        { x: 0, y: 10 },
        { x: 300, y: 10 },
      ]),
    ).toEqual([
      { x: 0, y: 10 },
      { x: 150, y: 10 },
      { x: 150, y: 10 },
      { x: 300, y: 10 },
    ]);
  });

  it('deja como está una que ya tiene tramos de en medio', () => {
    expect(editableRoute(z)).toBe(z);
  });
});

describe('segmentHandles', () => {
  it('pone un asa en cada tramo de en medio, nunca en el primero ni en el último', () => {
    expect(segmentHandles(z)).toEqual([{ index: 1, axis: 'x', at: { x: 100, y: 100 } }]);
    const longer = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 40 },
      { x: 300, y: 40 },
    ];
    expect(segmentHandles(longer).map((h) => [h.index, h.axis])).toEqual([
      [1, 'x'],
      [2, 'y'],
      [3, 'x'],
    ]);
  });
});

describe('moveSegment', () => {
  it('desplaza el tramo en perpendicular y los vecinos se estiran', () => {
    expect(moveSegment(z, 1, 40)).toEqual([
      { x: 0, y: 0 },
      { x: 140, y: 0 },
      { x: 140, y: 200 },
      { x: 300, y: 200 },
    ]);
  });

  it('un tramo horizontal se mueve arriba o abajo', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 40 },
      { x: 300, y: 40 },
    ];
    expect(moveSegment(route, 2, -30).slice(2, 4)).toEqual([
      { x: 50, y: 70 },
      { x: 200, y: 70 },
    ]);
  });

  it('el primer y el último tramo no se mueven', () => {
    expect(moveSegment(z, 0, 40)).toBe(z);
    expect(moveSegment(z, 2, 40)).toBe(z);
  });
});

describe('fitRoute', () => {
  it('pega los extremos a los recursos y conserva lo de en medio', () => {
    expect(fitRoute(z, { x: 0, y: 30 }, { x: 320, y: 250 })).toEqual([
      { x: 0, y: 30 },
      { x: 100, y: 30 },
      { x: 100, y: 250 },
      { x: 320, y: 250 },
    ]);
  });
});

describe('routeSides y fitRoute con tramos verticales', () => {
  // Sale por abajo de un recurso y entra por arriba en otro.
  const down = [
    { x: 100, y: 58 },
    { x: 100, y: 120 },
    { x: 300, y: 120 },
    { x: 300, y: 200 },
  ];

  it('deduce los lados por la dirección del primer y el último tramo', () => {
    expect(routeSides(down)).toEqual({ from: 'bottom', to: 'top' });
    expect(
      routeSides([
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 80 },
        { x: 100, y: 80 },
      ]),
    ).toEqual({ from: 'right', to: 'left' });
  });

  it('al mover los recursos, los tramos verticales siguen verticales', () => {
    expect(fitRoute(down, { x: 140, y: 58 }, { x: 320, y: 220 })).toEqual([
      { x: 140, y: 58 },
      { x: 140, y: 120 },
      { x: 320, y: 120 },
      { x: 320, y: 220 },
    ]);
  });
});
