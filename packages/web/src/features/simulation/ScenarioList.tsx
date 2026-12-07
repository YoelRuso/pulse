import type { Scenario } from '@pulse/shared';
import type { Dispatch } from 'react';
import type { PlayerAction, PlayerState } from '../playback/player.js';

/** Los flujos de ejemplo, en el panel lateral. Elegir uno lo prepara; no lo ejecuta. */
export function ScenarioList({
  scenarios,
  state,
  dispatch,
}: {
  scenarios: readonly Scenario[];
  state: PlayerState;
  dispatch: Dispatch<PlayerAction>;
}) {
  return (
    <ul className="flex flex-col gap-1 p-2" aria-label="Flujos">
      {scenarios.map((s) => {
        const active = s.id === state.scenarioId;
        return (
          <li key={s.id}>
            <button
              type="button"
              aria-pressed={active}
              onClick={() =>
                dispatch({ type: 'select', scenarioId: s.id, stepCount: s.steps.length })
              }
              className={`flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors ${active ? 'border-accent/60 bg-selected text-ink' : 'border-transparent text-soft hover:bg-surface hover:text-ink'}`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${active ? 'bg-accent' : 'border border-muted'}`}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{s.name}</span>
                <span className="block text-[11px] text-muted">{s.steps.length} pasos</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
