import { describe, expect, it } from 'vitest';
import { canvasLayoutReducers, layoutSlot, MAX_SAVED_LAYOUTS } from './canvasLayout.js';

describe('canvasLayoutReducers.save', () => {
  it('añade lo movido sin olvidar lo que ya había en ese lienzo', () => {
    const slot = layoutSlot('en-vivo:UrbanMove', 'domain');
    const first = canvasLayoutReducers.save({}, slot, { a: { x: 1, y: 2 } });
    const second = canvasLayoutReducers.save(first, slot, { b: { x: 3, y: 4 } });
    expect(second[slot]).toEqual({ a: { x: 1, y: 2 }, b: { x: 3, y: 4 } });
  });

  it('cada forma de repartir se guarda aparte', () => {
    expect(layoutSlot('p', 'kind')).not.toBe(layoutSlot('p', 'domain'));
  });

  it('olvida el lienzo que lleva más tiempo sin tocarse', () => {
    let saved = {};
    for (let i = 0; i <= MAX_SAVED_LAYOUTS; i++) {
      saved = canvasLayoutReducers.save(saved, `p${i}|kind`, { a: { x: i, y: i } });
    }
    expect(Object.keys(saved)).toHaveLength(MAX_SAVED_LAYOUTS);
    expect(saved).not.toHaveProperty('p0|kind');
    // Volver a tocar uno lo pasa al final: es el último en olvidarse.
    saved = canvasLayoutReducers.save(saved, 'p1|kind', { b: { x: 0, y: 0 } });
    expect(Object.keys(saved).at(-1)).toBe('p1|kind');
  });
});

describe('canvasLayoutReducers.restore', () => {
  it('descarta lo que no son coordenadas', () => {
    expect(
      canvasLayoutReducers.restore({
        ok: { a: { x: 1, y: 2 }, b: { x: 'no', y: 2 }, c: { x: Infinity, y: 0 }, d: null },
        roto: 'texto',
        lista: [],
      }),
    ).toEqual({ ok: { a: { x: 1, y: 2 } } });
  });

  it('algo que no es un objeto se queda en nada', () => {
    expect(canvasLayoutReducers.restore(undefined)).toEqual({});
    expect(canvasLayoutReducers.restore([1, 2])).toEqual({});
  });
});

describe('canvasLayoutReducers.restoreRoutes', () => {
  it('guarda las rutas con dos puntos o más y descarta lo demás', () => {
    const ok = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    expect(
      canvasLayoutReducers.restoreRoutes({
        slot: { e1: ok, e2: [{ x: 0, y: 0 }], e3: [{ x: 0 }, { x: 1, y: 1 }], e4: 'no' },
        roto: 3,
      }),
    ).toEqual({ slot: { e1: ok } });
  });
});

describe('canvasLayoutReducers.restoreFolded', () => {
  it('se queda con las listas de ids y descarta lo demás', () => {
    expect(
      canvasLayoutReducers.restoreFolded({
        'a|service': ['svc:x', 3, 'grp:y'],
        'b|domain': 'svc:x',
        'c|service': [],
      }),
    ).toEqual({ 'a|service': ['svc:x', 'grp:y'], 'c|service': [] });
    expect(canvasLayoutReducers.restoreFolded(null)).toEqual({});
  });
});
