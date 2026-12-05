import { describe, expect, it } from 'vitest';
import { completedCount, initialPlayer, playerReducer, type PlayerAction } from './player.js';

const run = (actions: PlayerAction[], start = initialPlayer('err', 3)) =>
  actions.reduce(playerReducer, start);

describe('playerReducer', () => {
  it('recorre el escenario completo y se para al final', () => {
    let s = run([{ type: 'play' }]);
    expect(s).toMatchObject({ step: 0, phase: 'moving', playing: true });
    for (let i = 0; i < 3; i++) s = run([{ type: 'arrive' }, { type: 'advance' }], s);
    expect(s).toMatchObject({ step: 2, phase: 'arrived', playing: false });
    expect(completedCount(s)).toBe(3);
  });

  it('en pausa no avanza al siguiente paso', () => {
    const s = run([{ type: 'play' }, { type: 'pause' }, { type: 'arrive' }, { type: 'advance' }]);
    expect(s).toMatchObject({ step: 0, phase: 'arrived', playing: false });
  });

  it('paso a paso completa el salto en curso y después arranca el siguiente', () => {
    let s = run([{ type: 'play' }, { type: 'next' }]);
    expect(s).toMatchObject({ step: 0, phase: 'arrived', playing: false });
    s = run([{ type: 'next' }], s);
    expect(s).toMatchObject({ step: 1, phase: 'moving', playing: false });
  });

  it('ejecutar al terminar vuelve a empezar', () => {
    const s = run([{ type: 'seek', step: 2 }, { type: 'play' }]);
    expect(s).toMatchObject({ step: 0, phase: 'moving', playing: true });
  });

  it('limpiar vuelve al principio sin perder la velocidad', () => {
    const s = run([{ type: 'speed', speed: 2 }, { type: 'play' }, { type: 'reset' }]);
    expect(s).toMatchObject({ step: -1, playing: false, speed: 2 });
    expect(completedCount(s)).toBe(0);
  });

  it('cambiar de escenario reinicia el recorrido', () => {
    const s = run([{ type: 'play' }, { type: 'select', scenarioId: 'res', stepCount: 9 }]);
    expect(s).toMatchObject({ scenarioId: 'res', stepCount: 9, step: -1, playing: false });
  });

  it('saltar a un paso lo da por terminado', () => {
    const s = run([{ type: 'seek', step: 1 }]);
    expect(completedCount(s)).toBe(2);
  });
});
