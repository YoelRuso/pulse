import type { Hop } from '@pulse/shared';
import type { Dispatch } from 'react';
import { completedCount, SPEEDS, type PlayerAction, type PlayerState } from './player.js';

const secondary =
  'min-h-8 rounded-lg border border-line bg-surface px-2.5 py-1 text-[13px] font-semibold text-ink transition-colors hover:border-soft/50 disabled:cursor-not-allowed disabled:opacity-50';

type StepTone = 'done' | 'current' | 'failed' | 'pending';

const TONE_CLASS: Record<StepTone, string> = {
  done: 'bg-ok',
  current: 'bg-accent',
  failed: 'bg-err',
  // Gris con 3,3:1 sobre el reproductor (WCAG 1.4.11), como las conexiones en reposo.
  pending: 'bg-[#5e6977] group-hover:bg-soft/60',
};

/** El estado también se dice con palabras: el color solo no basta (WCAG 1.4.1). */
const TONE_TEXT: Record<StepTone, string> = {
  done: 'hecho',
  current: 'en curso',
  failed: 'con fallo',
  pending: 'pendiente',
};

function toneOf(state: PlayerState, index: number, failed: boolean): StepTone {
  const done = completedCount(state);
  if (index < done) return failed ? 'failed' : 'done';
  if (index === state.step) return 'current';
  return 'pending';
}

export interface TimelineStep {
  from: string;
  to: string;
  status: Hop['status'];
}

/**
 * Reproductor flotante sobre la parte baja del lienzo: controles, flujo o ejecución elegida,
 * paso actual y una línea de tiempo con un tramo por paso para saltar a cualquiera. Sirve igual
 * para la simulación y para las ejecuciones reales en vivo.
 */
export function PlaybackBar({
  title,
  correlationId,
  steps,
  state,
  dispatch,
  labelOf,
  playLabel = 'Ejecutar flujo',
  onPauseFollow,
  onDismiss,
}: {
  title: string;
  correlationId: string;
  steps: readonly TimelineStep[];
  state: PlayerState;
  dispatch: Dispatch<PlayerAction>;
  /** Nombre legible de un recurso, para anunciar cada paso de la línea de tiempo. */
  labelOf: (id: string) => string;
  playLabel?: string;
  /** En modo En vivo, pausa el seguimiento automático y limpia el lienzo. */
  onPauseFollow?: () => void;
  /** En modo En vivo, cierra la ejecución actual para volver a ver toda la arquitectura. */
  onDismiss?: () => void;
}) {
  const atEnd = state.step >= state.stepCount - 1 && state.phase === 'arrived';
  const shown = Math.max(0, state.step + 1);

  return (
    <div
      role="toolbar"
      aria-label="Reproducción"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-panel/90 px-3 py-2 shadow-lg shadow-black/50 backdrop-blur-sm"
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className="flex min-h-8 items-center gap-2 rounded-lg bg-run px-3 py-1 text-[13px] font-bold text-run-ink transition-[filter] hover:brightness-110"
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
          {state.playing ? 'Pausar' : playLabel}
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
      </div>

      <div className="min-w-48 flex-1">
        <p className="flex items-baseline gap-2 text-xs">
          <span className="min-w-0 truncate font-semibold text-ink" title={title}>
            {title}
          </span>
          <span className="min-w-0 truncate font-mono text-muted">{correlationId}</span>
          <span className="ml-auto shrink-0 font-mono text-muted">
            Paso {shown} de {state.stepCount}
          </span>
        </p>
        <div role="group" aria-label="Línea de tiempo" className="flex gap-1">
          {steps.map((step, i) => {
            const tone = toneOf(state, i, step.status !== 'ok');
            return (
              <button
                key={i}
                type="button"
                aria-label={`Paso ${i + 1}: ${labelOf(step.from)} → ${labelOf(step.to)}, ${TONE_TEXT[tone]}`}
                aria-current={i === state.step ? 'step' : undefined}
                title={`${i + 1}. ${labelOf(step.from)} → ${labelOf(step.to)}`}
                className="group flex h-6 min-w-3 flex-1 items-center"
                onClick={() => dispatch({ type: 'seek', step: i })}
              >
                <span
                  className={`w-full rounded-full transition-colors ${TONE_CLASS[tone]} ${i === state.step ? 'h-2.5' : 'h-1.5'}`}
                />
              </button>
            );
          })}
        </div>
      </div>

      <div role="group" aria-label="Velocidad" className="flex gap-1">
        {SPEEDS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={state.speed === v}
            className={`min-h-8 rounded-md border px-2 py-1 font-mono text-xs transition-colors ${state.speed === v ? 'border-accent bg-selected text-ink' : 'border-line bg-surface text-ink hover:border-soft/50'}`}
            onClick={() => dispatch({ type: 'speed', speed: v })}
          >
            {String(v).replace('.', ',')}×
          </button>
        ))}
      </div>

      {onPauseFollow && (
        <button
          type="button"
          onClick={onPauseFollow}
          title="Pausar el seguimiento en directo y mostrar toda la arquitectura"
          className={secondary}
        >
          Pausar directo
        </button>
      )}

      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          title="Quitar el recorrido y mostrar toda la arquitectura (Esc)"
          className={secondary}
        >
          Mostrar todo <span aria-hidden="true">✕</span>
        </button>
      )}
    </div>
  );
}
