// Los escenarios guardados del proyecto (ADR 0020), en el panel izquierdo: sus pasos, lanzarlos y
// cómo va cada uno. Lo que pasa después en la arquitectura se ve en el lienzo.
import type { GraphNode, SavedScenario } from '@pulse/shared';
import { useId } from 'react';
import {
  ACTION_TEXT,
  planScenario,
  runSummary,
  type PlannedStep,
  type StepState,
  type StepStatus,
} from './scenarioRun.js';
import type { ScenarioRun } from './useScenarioRun.js';

const STATUS: Record<StepStatus, { text: string; className: string }> = {
  pending: { text: '', className: 'text-muted' },
  waiting: { text: 'Esperando…', className: 'text-muted' },
  running: { text: 'Lanzando…', className: 'text-accent' },
  done: { text: 'Hecho', className: 'text-ok' },
  failed: { text: 'Error', className: 'text-err' },
  stopped: { text: 'Sin lanzar', className: 'text-muted' },
};

const button =
  'min-h-8 rounded-md border border-line px-2.5 py-1 text-[13px] font-semibold text-ink transition-colors hover:border-soft/50 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50';

const seconds = (ms: number) => `${(ms / 1000).toLocaleString('es-ES')} s`;

export interface SavedScenarioListProps {
  scenarios: readonly SavedScenario[];
  /** La arquitectura que se ve: de ahí salen los destinos. */
  nodes: readonly GraphNode[];
  run: ScenarioRun | null;
  /** Hay una ejecución en curso: no se lanza otra a la vez. */
  busy: boolean;
  onLaunch: (scenario: SavedScenario, nodes: readonly GraphNode[]) => void;
  onStop: () => void;
}

export function SavedScenarioList(props: SavedScenarioListProps) {
  return (
    <div className="flex flex-col gap-2 p-2">
      <p className="px-1 text-[11px] text-muted">
        Lanzan acciones de verdad en LocalStack. Si un paso falla, los siguientes no se lanzan.
      </p>
      <ul className="flex flex-col gap-2" aria-label="Escenarios del proyecto">
        {props.scenarios.map((scenario) => (
          <ScenarioCard key={scenario.name} scenario={scenario} {...props} />
        ))}
      </ul>
    </div>
  );
}

function ScenarioCard({
  scenario,
  nodes,
  run,
  busy,
  onLaunch,
  onStop,
}: SavedScenarioListProps & { scenario: SavedScenario }) {
  const id = useId();
  const plan = planScenario(scenario, nodes);
  const mine = run?.scenario === scenario ? run : null;
  const discovered = nodes.length > 0;
  return (
    <li
      aria-labelledby={id}
      className="flex flex-col gap-2 rounded-md border border-line px-2.5 py-2"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 id={id} className="text-[13px] font-semibold break-words text-ink">
            {scenario.name}
          </h3>
          {scenario.description !== undefined && (
            <p className="text-[11px] text-muted">{scenario.description}</p>
          )}
        </div>
        <button
          type="button"
          className={button}
          onClick={() => onLaunch(scenario, nodes)}
          disabled={busy || !plan.ready}
          aria-label={`Lanzar ${scenario.name}`}
        >
          Lanzar
        </button>
      </div>
      <ol className="flex flex-col gap-1 text-[12px] text-soft">
        {plan.steps.map((planned, index) => (
          <Step
            key={index}
            planned={planned}
            state={mine?.steps[index]}
            // Sin arquitectura faltarían todos: se dice una vez, abajo.
            showMissing={discovered}
          />
        ))}
      </ol>
      {!discovered && (
        <p className="text-[11px] text-muted">
          Se podrá lanzar cuando se descubra la arquitectura.
        </p>
      )}
      <div className={`flex items-center gap-2 ${mine ? '' : '-mt-2'}`}>
        {/* Vacía también está: un lector de pantalla solo anuncia una región que ya existía. */}
        <p role="status" className="min-w-0 flex-1 text-[11px] text-muted">
          {mine && runSummary(mine.steps)}
        </p>
        {/* Lejos de Lanzar: si ocupara su sitio, el segundo clic de un doble clic lo detendría. */}
        {mine && busy && (
          <button
            type="button"
            className={button}
            onClick={onStop}
            aria-label={`Detener ${scenario.name}`}
          >
            Detener
          </button>
        )}
      </div>
    </li>
  );
}

function Step({
  planned: { step, target },
  state,
  showMissing,
}: {
  planned: PlannedStep;
  state: StepState | undefined;
  showMissing: boolean;
}) {
  const status = state && STATUS[state.status];
  const problem = state?.message ?? (!target.ok && showMissing ? target.message : undefined);
  return (
    <li className="flex flex-col">
      <span className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 break-words">
          {ACTION_TEXT[step.action]}{' '}
          <span className="font-mono text-ink">{target.ok ? target.label : step.target}</span>
          {step.waitMs ? (
            <span className="text-muted"> · {seconds(step.waitMs)} después</span>
          ) : null}
        </span>
        {status && status.text !== '' && (
          <span className={`shrink-0 text-[11px] font-semibold ${status.className}`}>
            {status.text}
          </span>
        )}
      </span>
      {problem !== undefined && <span className="text-[11px] break-words text-err">{problem}</span>}
    </li>
  );
}
