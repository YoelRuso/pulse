import type { Scenario } from '@pulse/shared';
import type { Dispatch } from 'react';
import { SPEEDS, type PlayerAction, type PlayerState } from './player.js';

const pill = (on: boolean) =>
  `rounded-full border px-3.5 py-2 text-[13px] font-semibold transition-colors ${on ? 'border-accent bg-selected text-ink' : 'border-line bg-surface text-ink hover:border-soft/50'}`;

const secondary =
  'min-h-10 rounded-lg border border-line bg-surface px-3.5 py-2 text-[13px] font-semibold text-ink transition-colors hover:border-soft/50 disabled:cursor-not-allowed disabled:opacity-50';

export function ScenarioBar({
  scenarios,
  state,
  dispatch,
}: {
  scenarios: readonly Scenario[];
  state: PlayerState;
  dispatch: Dispatch<PlayerAction>;
}) {
  const atEnd = state.step >= state.stepCount - 1 && state.phase === 'arrived';

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-5 py-2.5">
      <div
        role="group"
        aria-labelledby="scenario-label"
        className="flex flex-wrap items-center gap-2"
      >
        <span id="scenario-label" className="mr-1 text-xs text-muted">
          Flujo
        </span>
        {scenarios.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={s.id === state.scenarioId}
            className={pill(s.id === state.scenarioId)}
            onClick={() =>
              dispatch({ type: 'select', scenarioId: s.id, stepCount: s.steps.length })
            }
          >
            {s.name}
          </button>
        ))}
      </div>

      <div className="flex-1" />

      <button
        type="button"
        className="flex min-h-10 items-center gap-2 rounded-lg bg-run px-4 py-2 text-[13px] font-bold text-run-ink transition-[filter] hover:brightness-110"
        onClick={() => dispatch({ type: state.playing ? 'pause' : 'play' })}
      >
        {state.playing ? (
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2 1h3v10H2zM7 1h3v10H7z" fill="currentColor" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2 1l9 5-9 5z" fill="currentColor" />
          </svg>
        )}
        {state.playing ? 'Pausar' : 'Ejecutar flujo'}
      </button>
      <button
        type="button"
        className={secondary}
        disabled={atEnd}
        onClick={() => dispatch({ type: 'next' })}
      >
        Paso a paso
      </button>
      <button
        type="button"
        className={secondary}
        disabled={state.step < 0}
        onClick={() => dispatch({ type: 'reset' })}
      >
        Limpiar
      </button>

      <div role="group" aria-label="Velocidad" className="flex gap-1">
        {SPEEDS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={state.speed === v}
            className={`rounded-md border px-2.5 py-2 font-mono text-xs transition-colors ${state.speed === v ? 'border-accent bg-selected text-ink' : 'border-line bg-surface text-ink hover:border-soft/50'}`}
            onClick={() => dispatch({ type: 'speed', speed: v })}
          >
            {String(v).replace('.', ',')}×
          </button>
        ))}
      </div>
    </div>
  );
}
