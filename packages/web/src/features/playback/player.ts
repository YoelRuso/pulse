// Reproductor de cualquier recorrido (un escenario de la simulación o una ejecución real) como
// función pura: sin React ni temporizadores, para poder probarlo. Quien lo usa pone los
// temporizadores y lleva el resultado al almacén.

export type Speed = 0.5 | 1 | 2;
export const SPEEDS: readonly Speed[] = [0.5, 1, 2];

export interface PlayerState {
  scenarioId: string;
  stepCount: number;
  /** Índice del paso actual; -1 antes de empezar. */
  step: number;
  /** `moving`: el mensaje va de camino. `arrived`: el paso actual ya terminó. */
  phase: 'moving' | 'arrived';
  playing: boolean;
  speed: Speed;
}

export type PlayerAction =
  | { type: 'select'; scenarioId: string; stepCount: number }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'next' }
  | { type: 'reset' }
  | { type: 'arrive' }
  | { type: 'advance' }
  | { type: 'seek'; step: number }
  | { type: 'speed'; speed: Speed };

export function initialPlayer(scenarioId: string, stepCount: number): PlayerState {
  return { scenarioId, stepCount, step: -1, phase: 'arrived', playing: false, speed: 1 };
}

const isLast = (s: PlayerState) => s.step >= s.stepCount - 1;
const finished = (s: PlayerState) => isLast(s) && s.phase === 'arrived';

export function playerReducer(state: PlayerState, action: PlayerAction): PlayerState {
  switch (action.type) {
    case 'select':
      return { ...initialPlayer(action.scenarioId, action.stepCount), speed: state.speed };
    case 'play':
      if (state.playing) return state;
      // Sin empezar o ya terminado: vuelve a empezar desde el primer paso.
      if (state.step < 0 || finished(state)) {
        return { ...state, step: 0, phase: 'moving', playing: true };
      }
      return { ...state, playing: true };
    case 'pause':
      return state.playing ? { ...state, playing: false } : state;
    case 'next':
      // Paso a paso: termina el salto en curso o, si ya terminó, arranca el siguiente.
      if (state.phase === 'moving') return { ...state, phase: 'arrived', playing: false };
      if (isLast(state)) return { ...state, playing: false };
      return { ...state, step: state.step + 1, phase: 'moving', playing: false };
    case 'reset':
      return { ...state, step: -1, phase: 'arrived', playing: false };
    case 'arrive':
      return state.phase === 'moving' ? { ...state, phase: 'arrived' } : state;
    case 'advance':
      if (!state.playing || state.phase !== 'arrived') return state;
      if (isLast(state)) return { ...state, playing: false };
      return { ...state, step: state.step + 1, phase: 'moving' };
    case 'seek': {
      const step = Math.max(-1, Math.min(action.step, state.stepCount - 1));
      return { ...state, step, phase: 'arrived', playing: false };
    }
    case 'speed':
      return { ...state, speed: action.speed };
  }
}

/** Cuántos pasos están terminados con este estado. */
export function completedCount(state: PlayerState): number {
  if (state.step < 0) return 0;
  return state.phase === 'arrived' ? state.step + 1 : state.step;
}
