// Recorrido en vivo en el lienzo (ADR 0010). Guarda las ejecuciones que llegan por SSE y las
// anima con el mismo reproductor que la simulación: en modo «Seguir en directo» cada ejecución
// nueva se reproduce al llegar, una detrás de otra; elegir una de la lista la repite.
import type { Execution } from '@pulse/shared';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useFlowStore } from '../../store/flow.js';
import { pathOf } from '../../store/trace.js';
import { completedCount, initialPlayer, playerReducer } from '../playback/player.js';
import { GAP_MS, HOP_MS } from '../playback/timing.js';
import { lastHopAt, upsertExecution } from './executions.js';

/**
 * Lo que llega al abrir el canal son ejecuciones pasadas (el backend envía las recientes): se
 * listan, pero solo se animan las que han pasado hace menos de esto.
 */
export const FRESH_MS = 15_000;
/** Ejecuciones esperando turno para animarse; si llegan más, se saltan las más antiguas. */
export const MAX_QUEUE = 5;

export function isFresh(execution: Execution, since: number): boolean {
  const at = lastHopAt(execution);
  return at !== undefined && Date.parse(at) >= since - FRESH_MS;
}

/** Añade a la cola, sustituyendo la versión anterior de la misma ejecución si esperaba. */
export function enqueue(queue: readonly Execution[], execution: Execution): Execution[] {
  const next = [...queue.filter((e) => e.id !== execution.id), execution];
  return next.slice(-MAX_QUEUE);
}

export function useLivePlayback() {
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [follow, setFollowState] = useState(true);
  const followRef = useRef(follow);
  const [state, dispatch] = useReducer(playerReducer, undefined, () => initialPlayer('', 0));
  /** La versión de la ejecución que se está animando: no cambia a mitad aunque llegue otra. */
  const [current, setCurrent] = useState<Execution | null>(null);
  const queue = useRef<Execution[]>([]);
  // Se fija una vez, al abrir la vista: lo anterior es historia, no se anima.
  const [openedAt] = useState(() => Date.now());

  const play = useCallback((execution: Execution) => {
    setCurrent(execution);
    dispatch({ type: 'select', scenarioId: execution.id, stepCount: execution.hops.length });
    dispatch({ type: 'play' });
  }, []);

  // Ocupado mientras anima o mientras el usuario está pausado inspeccionando un paso intermedio.
  const pausedMidway = current !== null && state.step >= 0 && state.step < state.stepCount - 1;
  const busy = state.playing || state.phase === 'moving' || pausedMidway;
  // Solo sirve para que el efecto que vacía la cola se entere de que hay algo nuevo.
  const [queued, setQueued] = useState(0);

  /** Una ejecución nueva o que ha crecido, tal como llega por SSE. */
  const receive = useCallback(
    (execution: Execution) => {
      setExecutions((list) => upsertExecution(list, execution));
      useFlowStore.getState().noteEvents(execution.hops);
      if (followRef.current && isFresh(execution, openedAt)) {
        queue.current = enqueue(queue.current, execution);
        setQueued((n) => n + 1);
      }
    },
    [openedAt],
  );

  // Terminada la animación en curso, la siguiente de la cola.
  useEffect(() => {
    if (busy) return;
    const next = queue.current.shift();
    if (next) play(next);
  }, [busy, queued, play]);

  /** Repetir una ejecución de la lista. Pasa delante de la cola. */
  const select = useCallback(
    (id: string) => {
      const execution = executions.find((e) => e.id === id);
      if (execution) play(execution);
    },
    [executions, play],
  );

  const setFollow = useCallback((value: boolean) => {
    followRef.current = value;
    if (!value) queue.current = [];
    setFollowState(value);
  }, []);

  // Temporizadores: igual que en la simulación, respetando la velocidad elegida.
  useEffect(() => {
    if (state.phase === 'moving') {
      const t = setTimeout(() => dispatch({ type: 'arrive' }), HOP_MS / state.speed);
      return () => clearTimeout(t);
    }
    if (state.playing) {
      const t = setTimeout(() => dispatch({ type: 'advance' }), GAP_MS / state.speed);
      return () => clearTimeout(t);
    }
  }, [state.phase, state.playing, state.step, state.speed]);

  const setLiveTrace = useFlowStore((s) => s.setLiveTrace);
  const setPath = useFlowStore((s) => s.setPath);

  // El recorrido de la ejecución que se anima, para atenuar lo demás.
  useEffect(() => {
    setPath(current ? pathOf(current.hops) : null);
  }, [current, setPath]);
  useEffect(() => () => setPath(null), [setPath]);

  // Los saltos son los de la propia ejecución: el almacén reconoce el salto en curso por su
  // identidad y no reinicia la animación si nada ha cambiado.
  useEffect(() => {
    if (!current || current.id !== state.scenarioId) return;
    const hops = current.hops;
    const inFlight = state.phase === 'moving' ? (hops[state.step] ?? null) : null;
    setLiveTrace({
      completed: hops.slice(0, completedCount(state)),
      inFlight,
      hopDurationMs: HOP_MS / state.speed,
    });
  }, [current, state, setLiveTrace]);

  /**
   * Quita la ejecución del lienzo y vuelve a verse toda la arquitectura. Con «Seguir en directo»,
   * la siguiente que llegue se anima igual.
   */
  const dismiss = useCallback(() => {
    queue.current = [];
    setCurrent(null);
    dispatch({ type: 'select', scenarioId: '', stepCount: 0 });
    setLiveTrace({ completed: [], inFlight: null, hopDurationMs: HOP_MS });
  }, [setLiveTrace]);

  return {
    executions,
    state,
    dispatch,
    dismiss,
    follow,
    setFollow,
    receive,
    select,
    /** La ejecución que se ve en el lienzo, si hay alguna. */
    currentId: current?.id ?? null,
  };
}
