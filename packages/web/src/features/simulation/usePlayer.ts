// Pone los temporizadores al reproductor y lleva su estado al almacén del lienzo como una traza
// de saltos, igual que lo hará la fuente en vivo.
import type { Graph, Hop, Scenario, SimulationFixture } from '@pulse/shared';
import { useEffect, useReducer, useRef } from 'react';
import { useFlowStore } from '../../store/flow.js';
import { pathOf } from '../../store/trace.js';
import { buildMessage } from './envelope.js';
import {
  completedCount,
  initialPlayer,
  playerReducer,
  type PlayerState,
} from '../playback/player.js';
import { GAP_MS, HOP_MS } from '../playback/timing.js';

function toHop(scenario: Scenario, index: number, at: Date, graph: Graph): Hop {
  const step = scenario.steps[index];
  if (!step) throw new Error(`Paso ${index} fuera del escenario ${scenario.id}`);
  const { note: _note, ...hop } = step;
  return {
    ...hop,
    at: at.toISOString(),
    correlationId: scenario.correlationId,
    message: buildMessage(scenario, index, at, graph),
  };
}

export function usePlayer({ graph, scenarios }: SimulationFixture) {
  const first = scenarios[0];
  if (!first) throw new Error('El fixture no tiene escenarios');

  const [state, dispatch] = useReducer(playerReducer, undefined, () =>
    initialPlayer(first.id, first.steps.length),
  );
  const scenario = scenarios.find((s) => s.id === state.scenarioId) ?? first;

  // Temporizadores: el salto en curso llega, y en reproducción continua se pasa al siguiente.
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

  // Cada salto se crea una vez, con la hora a la que empieza, y se reutiliza mientras dure la
  // ejecución: así el almacén reconoce el salto en curso por su identidad.
  const hops = useRef<{ scenarioId: string; list: Hop[] }>({ scenarioId: '', list: [] });
  const setTrace = useFlowStore((s) => s.setTrace);
  const setPath = useFlowStore((s) => s.setPath);

  // Los escenarios dicen qué eventos existen: sus nombres salen en el lienzo sin reproducirlos.
  const noteEvents = useFlowStore((s) => s.noteEvents);
  useEffect(() => {
    noteEvents(scenarios.flatMap((s) => s.steps));
  }, [scenarios, noteEvents]);

  // El recorrido del escenario elegido, para atenuar lo demás. Al salir de la simulación se
  // quita: otra fuente no tiene por qué saberlo.
  useEffect(() => {
    setPath(pathOf(scenario.steps));
    return () => setPath(null);
  }, [scenario, setPath]);

  useEffect(() => {
    // Ejecución nueva: otro escenario, limpiar, o volver a empezar tras terminar.
    const restarted = state.step === 0 && state.phase === 'moving' && hops.current.list.length > 1;
    if (hops.current.scenarioId !== scenario.id || state.step < 0 || restarted) {
      hops.current = { scenarioId: scenario.id, list: [] };
    }
    const list = hops.current.list;
    const hopAt = (i: number) => (list[i] ??= toHop(scenario, i, new Date(), graph));
    const done = completedCount(state);
    const completed = Array.from({ length: done }, (_, i) => hopAt(i));
    const inFlight = state.phase === 'moving' ? hopAt(state.step) : null;
    setTrace({ completed, inFlight, hopDurationMs: HOP_MS / state.speed });
  }, [scenario, state, setTrace, graph]);

  return { state, dispatch, scenario };
}

export type PlayerControls = ReturnType<typeof usePlayer>;
export type { PlayerState };
