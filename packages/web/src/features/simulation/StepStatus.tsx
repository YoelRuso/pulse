import type { Scenario } from '@pulse/shared';
import type { PlayerState } from './player.js';

/** Línea inferior con el paso actual y su explicación; se anuncia a los lectores de pantalla. */
export function StepStatus({ scenario, state }: { scenario: Scenario; state: PlayerState }) {
  const step = state.step >= 0 ? scenario.steps[state.step] : undefined;

  return (
    <footer
      className="flex min-h-11 items-center gap-3 border-t border-line bg-panel px-5 py-2 text-[13px]"
      aria-live="polite"
    >
      <span className="shrink-0 font-mono text-xs text-muted">
        Paso {Math.max(0, state.step + 1)} de {scenario.steps.length}
      </span>
      <span className="shrink-0 font-mono text-xs text-muted">{scenario.correlationId}</span>
      {step ? (
        <span className="min-w-0 truncate text-soft">
          {step.note}
          {step.stateChange && (
            <span className="ml-2 rounded bg-surface px-1.5 py-px font-mono text-xs text-warn">
              {step.stateChange}
            </span>
          )}
        </span>
      ) : (
        <span className="text-muted">
          Pulsa «Ejecutar flujo» para ver el recorrido del mensaje.
        </span>
      )}
    </footer>
  );
}
