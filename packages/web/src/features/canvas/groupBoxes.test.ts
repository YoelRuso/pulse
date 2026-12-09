import { describe, expect, it } from 'vitest';
import { boxAround, marginOf, membersBounds, refitBoxes, type Margin } from './groupBoxes.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

const MARGIN: Margin = { top: 48, right: 20, bottom: 20, left: 20 };

describe('membersBounds', () => {
  it('sin recursos no hay caja', () => {
    expect(membersBounds([])).toBeNull();
  });

  it('envuelve a todos los recursos, con su tamaño', () => {
    expect(
      membersBounds([
        { x: 100, y: 50 },
        { x: 400, y: 200 },
      ]),
    ).toEqual({ x: 100, y: 50, width: 300 + NODE_WIDTH, height: 150 + NODE_HEIGHT });
  });
});

describe('marginOf y boxAround', () => {
  it('conserva el margen que dejó ELK', () => {
    const members = { x: 120, y: 160, width: 300, height: 100 };
    const box = { x: 90, y: 100, width: 360, height: 190 };
    const margin = marginOf(box, members, MARGIN);
    expect(margin).toEqual({ top: 60, left: 30, right: 30, bottom: 30 });
    expect(boxAround(members, margin)).toEqual(box);
  });

  it('nunca deja menos que el mínimo', () => {
    const members = { x: 0, y: 0, width: 100, height: 100 };
    expect(marginOf(members, members, MARGIN)).toEqual(MARGIN);
  });
});

describe('refitBoxes', () => {
  const box = (x: number, y: number, width: number, height: number) => ({
    id: 'group:Pedidos',
    type: 'domain',
    position: { x, y },
    width,
    height,
    data: { margin: MARGIN },
  });
  const resource = (id: string, x: number, y: number) => ({
    id,
    type: 'resource',
    position: { x, y },
    data: {},
  });
  const memberOf = new Map([
    ['a', ['group:Pedidos']],
    ['b', ['group:Pedidos']],
  ]);

  it('la caja crece y encoge con sus recursos', () => {
    const nodes = [box(0, 0, 10, 10), resource('a', 100, 100), resource('b', 500, 300)];
    const [fitted] = refitBoxes(nodes, memberOf);
    expect(fitted).toMatchObject({
      position: { x: 80, y: 52 },
      width: 400 + NODE_WIDTH + 40,
      height: 200 + NODE_HEIGHT + 68,
    });
    const closer = refitBoxes(
      [fitted!, resource('a', 100, 100), resource('b', 200, 100)],
      memberOf,
    );
    expect(closer[0]).toMatchObject({ width: 100 + NODE_WIDTH + 40, height: NODE_HEIGHT + 68 });
  });

  it('si nada cambia devuelve la misma lista', () => {
    const nodes = [
      box(80, 52, NODE_WIDTH + 40, NODE_HEIGHT + 68),
      resource('a', 100, 100),
      resource('b', 100, 100),
    ];
    expect(refitBoxes(nodes, memberOf)).toBe(nodes);
  });

  it('una caja sin margen o sin recursos se queda como está', () => {
    const empty = { ...box(0, 0, 10, 10), id: 'group:Vacío' };
    const noMargin = { ...box(0, 0, 10, 10), data: {} };
    const nodes = [empty, noMargin, resource('a', 100, 100)];
    const result = refitBoxes(nodes, memberOf);
    expect(result[0]).toBe(empty);
    expect(result[1]).toBe(noMargin);
  });

  it('una caja y su subcaja crecen a la vez con el mismo recurso', () => {
    const section = { margin: { top: 30, right: 12, bottom: 12, left: 12 } };
    const outer = { margin: { top: 78, right: 28, bottom: 28, left: 28 } };
    const nodes = [
      { id: 'svc:a', type: 'domain', position: { x: 0, y: 0 }, width: 1, height: 1, data: outer },
      {
        id: 'svc:a#queues',
        type: 'domain',
        position: { x: 0, y: 0 },
        width: 1,
        height: 1,
        data: section,
      },
      resource('q', 100, 100),
    ];
    const chains = new Map([['q', ['svc:a', 'svc:a#queues']]]);
    const [box1, box2] = refitBoxes(nodes, chains);
    expect(box2).toMatchObject({ position: { x: 88, y: 70 }, width: NODE_WIDTH + 24 });
    expect(box1).toMatchObject({ position: { x: 72, y: 22 }, width: NODE_WIDTH + 56 });
  });
});
