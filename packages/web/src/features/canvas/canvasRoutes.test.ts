import { describe, expect, it } from 'vitest';
import { canvasRouting, canvasRoutes, pickSides } from './canvasRoutes.js';
import {
  FOLDED_LABEL_GAP,
  FOLDED_LABEL_HEIGHT,
  FOLDED_SIZE,
  NODE_HEIGHT,
  NODE_WIDTH,
} from './nodeKinds.js';

const resource = (id: string, x: number, y: number) => ({
  id,
  type: 'resource',
  position: { x, y },
});
const mid = NODE_HEIGHT / 2;
const edge = { id: 'e', source: 'a', target: 'b' };
const elk = {
  e: [
    { x: NODE_WIDTH, y: mid },
    { x: 400, y: mid },
  ],
};

describe('canvasRoutes', () => {
  it('usa la ruta de ELK si los recursos siguen donde los dejó', () => {
    const nodes = [resource('a', 0, 0), resource('b', 400, 0)];
    expect(canvasRoutes([edge], nodes, elk, null).e).toBe(elk.e);
  });

  it('si se mueve un recurso, la traza de nuevo hasta donde está', () => {
    const nodes = [resource('a', 0, 0), resource('b', 400, 100)];
    const route = canvasRoutes([edge], nodes, elk, null).e;
    expect(route).not.toBe(elk.e);
    expect(route?.[0]).toEqual({ x: NODE_WIDTH, y: mid });
    expect(route?.at(-1)).toEqual({ x: 400, y: 100 + mid });
  });

  it('entre dominios no usa la de ELK, aunque nada se haya movido', () => {
    const nodes = [resource('a', 0, 0), resource('b', 400, 0)];
    const members = new Map([
      ['a', ['group:A']],
      ['b', ['group:B']],
    ]);
    expect(canvasRoutes([edge], nodes, elk, members).e).not.toBe(elk.e);
    const same = new Map([
      ['a', ['group:A']],
      ['b', ['group:A']],
    ]);
    expect(canvasRoutes([edge], nodes, elk, same).e).toBe(elk.e);
  });

  it('sin ruta de ELK también se traza', () => {
    const nodes = [resource('a', 0, 0), resource('b', 400, 0)];
    expect(canvasRoutes([edge], nodes, {}, null).e).toEqual([
      { x: NODE_WIDTH, y: mid },
      { x: 400, y: mid },
    ]);
  });

  it('la ajustada a mano gana y se pega a donde están los recursos', () => {
    const nodes = [resource('a', 0, 0), resource('b', 400, 100)];
    const manual = {
      e: [
        { x: NODE_WIDTH, y: mid },
        { x: 300, y: mid },
        { x: 300, y: 100 + mid },
        { x: 400, y: 100 + mid },
      ],
    };
    expect(canvasRoutes([edge], nodes, elk, null, manual).e).toEqual(manual.e);
    const moved = [resource('a', 0, 20), resource('b', 400, 100)];
    expect(canvasRoutes([edge], moved, elk, null, manual).e?.slice(0, 2)).toEqual([
      { x: NODE_WIDTH, y: 20 + mid },
      { x: 300, y: 20 + mid },
    ]);
  });

  it('una conexión a un recurso que no está se queda sin ruta', () => {
    expect(canvasRoutes([edge], [resource('a', 0, 0)], {}, null)).toEqual({});
  });
});

describe('canvasRoutes con cajas plegadas', () => {
  it('la conexión sale del borde de la tarjeta, con su tamaño', () => {
    const nodes = [
      { id: 'svc:a', type: 'folded', position: { x: 0, y: 0 }, width: 250, height: 92 },
      { id: 'q', type: 'resource', position: { x: 500, y: 17 } },
    ];
    const routes = canvasRoutes(
      [{ id: 'e', source: 'svc:a', target: 'q' }],
      nodes,
      {},
      new Map([['q', ['svc:b']]]),
    );
    expect(routes.e?.[0]).toEqual({ x: 250, y: 46 });
    expect(routes.e?.at(-1)).toEqual({ x: 500, y: 46 });
  });

  const card = (id: string, x: number, y: number) => ({
    id,
    type: 'folded',
    position: { x, y },
    width: FOLDED_SIZE,
    height: FOLDED_SIZE,
  });

  it('una tarjeta con otra debajo no sale por abajo: tacharía su nombre', () => {
    const nodes = [card('a', 0, 0), card('b', 0, 400)];
    const { sides } = canvasRouting([edge], nodes, {}, new Map());
    expect(sides.e?.from).not.toBe('bottom');
    expect(sides.e?.to).toBe('top');
  });

  it('una conexión que pasa por el nombre de otra tarjeta lo rodea', () => {
    // Recta de a a b, a la altura del nombre de la de en medio.
    const middle = card('m', 300, 0);
    const y = FOLDED_SIZE + FOLDED_LABEL_GAP + FOLDED_LABEL_HEIGHT / 2;
    const nodes = [card('a', 0, y - FOLDED_SIZE / 2), middle, card('b', 600, y - FOLDED_SIZE / 2)];
    const route = canvasRoutes([edge], nodes, {}, new Map()).e!;
    const crosses = route.slice(1).some((p, i) => {
      const prev = route[i]!;
      const sameHeight =
        prev.y === p.y && Math.abs(p.y - y) < FOLDED_LABEL_HEIGHT / 2 && prev.x !== p.x;
      return sameHeight && Math.min(prev.x, p.x) < 412 && Math.max(prev.x, p.x) > 300;
    });
    expect(crosses).toBe(false);
  });
});

describe('lados de cada conexión', () => {
  const box = (x: number, y: number) => ({ x, y, width: NODE_WIDTH, height: NODE_HEIGHT });

  it('elige el eje en que los dos están más separados', () => {
    expect(pickSides(box(0, 0), box(400, 0))).toEqual({ from: 'right', to: 'left' });
    expect(pickSides(box(0, 0), box(100, 300))).toEqual({ from: 'bottom', to: 'top' });
    expect(pickSides(box(0, 300), box(100, 0))).toEqual({ from: 'top', to: 'bottom' });
    expect(pickSides(box(400, 0), box(0, 20))).toEqual({ from: 'left', to: 'right' });
    // Casi pegados: lo de siempre.
    expect(pickSides(box(0, 0), box(30, 70))).toEqual({ from: 'right', to: 'left' });
  });

  it('el destino de abajo se traza de borde inferior a borde superior', () => {
    const nodes = [resource('a', 0, 0), resource('b', 100, 300)];
    const { routes, sides } = canvasRouting([edge], nodes, {}, null);
    expect(sides.e).toEqual({ from: 'bottom', to: 'top' });
    expect(routes.e?.[0]).toEqual({ x: NODE_WIDTH / 2, y: NODE_HEIGHT });
    expect(routes.e?.at(-1)).toEqual({ x: 100 + NODE_WIDTH / 2, y: 300 });
    // Sale hacia abajo y entra hacia abajo.
    expect(routes.e?.[1]?.x).toBe(NODE_WIDTH / 2);
    expect(routes.e?.at(-2)?.x).toBe(100 + NODE_WIDTH / 2);
  });

  it('lo de ELK y lo ajustado a mano siguen de lado a lado', () => {
    const nodes = [resource('a', 0, 0), resource('b', 400, 0)];
    expect(canvasRouting([edge], nodes, elk, null).sides.e).toEqual({ from: 'right', to: 'left' });
  });

  it('si el lado preferido está tapado por un recurso pegado, entra por un lado libre', () => {
    // `above` está pegado encima de `b` (20 px de hueco): entrar por `top` chocaría con `above`,
    // así que elige entrar por un lateral libre.
    const nodes = [
      resource('a', 0, 0),
      resource('above', 100, 300),
      resource('b', 100, 300 + NODE_HEIGHT + 20),
    ];
    const { sides } = canvasRouting([edge], nodes, {}, null);
    expect(sides.e?.to).not.toBe('top');
  });
});

describe('un punto para cada conexión', () => {
  // Tres recursos a la izquierda, uno encima de otro, que llegan todos a `t`.
  const nodes = [
    resource('a', 0, 0),
    resource('b', 0, 100),
    resource('c', 0, 200),
    resource('t', 500, 100),
  ];
  const into = ['c', 'a', 'b'].map((s) => ({ id: s, source: s, target: 't' }));

  it('las que llegan por el mismo lado entran por puntos distintos, en orden y sin cruzarse', () => {
    const { routes, ends } = canvasRouting(into, nodes, {}, null);
    const arrivals = ['a', 'b', 'c'].map((id) => routes[id]?.at(-1));
    // Todas en el borde izquierdo de `t`, de arriba abajo como sus orígenes.
    for (const p of arrivals) expect(p?.x).toBe(500);
    const ys = arrivals.map((p) => p?.y ?? 0);
    expect(ys[0]).toBeLessThan(ys[1]!);
    expect(ys[1]).toBeLessThan(ys[2]!);
    // Dentro del lado, y cada extremo donde dice `ends`.
    for (const y of ys) expect(Math.abs(y - (100 + mid))).toBeLessThan(mid);
    expect(ends.a?.to).toBe(ys[0]! - (100 + mid));
  });

  it('la de ELK sigue en el centro y las demás le dejan el sitio', () => {
    const elkInto = {
      b: [
        { x: NODE_WIDTH, y: 100 + mid },
        { x: 500, y: 100 + mid },
      ],
    };
    const { routes, ends } = canvasRouting(into, nodes, elkInto, null);
    expect(routes.b).toBe(elkInto.b);
    expect(ends.b).toBeUndefined();
    expect(routes.a?.at(-1)?.y).not.toBe(100 + mid);
    expect(routes.c?.at(-1)?.y).not.toBe(100 + mid);
  });
});
