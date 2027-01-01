// La ejecución en curso de un escenario guardado (ADR 0020). Vive en la vista En vivo, no en la
// lista: cambiar de panel no la corta. Cambiar de conexión o de proyecto, sí.
import type { Connection, GraphNode, ProjectSummary, SavedScenario } from '@pulse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { initialSteps, planScenario, runStepApi, runSteps, type StepState } from './scenarioRun.js';

export interface ScenarioRun {
  /** El mismo objeto de la lista: si el proyecto se recarga, lo de antes ya no le corresponde. */
  scenario: SavedScenario;
  steps: readonly StepState[];
}

/** Espera `ms`, o menos si se aborta. */
export const abortableWait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });

export function useScenarioRun(connection: Connection | null, project: ProjectSummary | null) {
  const [run, setRun] = useState<ScenarioRun | null>(null);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const stop = useCallback(() => controller.current?.abort(), []);
  useEffect(() => stop, [connection, project, stop]);

  const launch = useCallback(
    (scenario: SavedScenario, nodes: readonly GraphNode[]) => {
      // El ref, porque dos clics seguidos llegan antes de que React repinte `busy`.
      if (controller.current || !connection) return;
      const current = new AbortController();
      controller.current = current;
      setBusy(true);
      setRun({ scenario, steps: initialSteps(scenario) });
      void runSteps(
        planScenario(scenario, nodes).steps,
        {
          act: (request) => runStepApi(request, connection),
          wait: abortableWait,
          values: {
            runId: crypto.randomUUID(),
            uuid: () => crypto.randomUUID(),
            now: () => new Date(),
          },
          onStep: (index, state) =>
            setRun((r) => r && { ...r, steps: r.steps.map((s, i) => (i === index ? state : s)) }),
        },
        current.signal,
      ).finally(() => {
        controller.current = null;
        setBusy(false);
      });
    },
    [connection],
  );

  return { run, busy, launch, stop };
}
