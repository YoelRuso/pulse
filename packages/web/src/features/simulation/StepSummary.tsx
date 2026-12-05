import type { Scenario } from '@pulse/shared';

/** Explicación del paso actual del escenario, para quien mira la demo. */
export function StepSummary({ scenario, step }: { scenario: Scenario; step: number }) {
  const current = step >= 0 ? scenario.steps[step] : undefined;
  if (!current?.note) return null;

  return (
    <span>
      {current.note}
      {current.stateChange && (
        <span className="ml-2 rounded bg-surface px-1.5 py-px font-mono text-xs text-warn">
          {current.stateChange}
        </span>
      )}
    </span>
  );
}
