import type { Execution, SpyStatus } from '@pulse/shared';
import { STATUS_LABEL } from '../execution/statusLabels.js';
import { executionOutcome, firstHop, hasInferred, lastHop, lastHopAt } from './executions.js';

export interface ExecutionListProps {
  /** Ya ordenadas, la más reciente primero. */
  executions: readonly Execution[];
  /** Etiqueta del nodo en el grafo. */
  labelOf: (nodeId: string) => string;
  selectedId: string | null;
  /** «Seguir en directo»: anima cada ejecución nueva al llegar. */
  follow: boolean;
  /** Repetir la ejecución en el lienzo. */
  onSelect: (id: string) => void;
  onFollowChange: (follow: boolean) => void;
  /** Colas espía (opcionales): si no viene, no se ofrece el interruptor. */
  spies?: SpyControl;
}

export interface SpyControl {
  status: SpyStatus | null;
  busy: boolean;
  error: string | null;
  onChange: (enabled: boolean) => void;
}

/** Interruptor de las colas espía, con lo que hace y lo que ha fallado. */
function SpyToggle({ status, busy, error, onChange }: SpyControl) {
  const on = status?.enabled ?? false;
  const message = error ?? status?.error ?? null;
  return (
    <div className="mt-1 flex flex-col gap-1">
      <button
        type="button"
        aria-pressed={on}
        aria-busy={busy}
        disabled={busy}
        onClick={() => onChange(!on)}
        className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${on ? 'border-accent/60 bg-selected text-ink' : 'border-line text-soft hover:bg-surface hover:text-ink'}`}
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${on ? 'bg-accent' : 'border border-muted'}`}
        />
        Colas espía
      </button>
      <p className="px-0.5 text-[11px] text-muted">
        {on
          ? `Espiando ${status?.spied ?? 0} ${status?.spied === 1 ? 'tópico o bus' : 'tópicos y buses'}.`
          : 'Crea en LocalStack una cola por tópico SNS y por bus de EventBridge para ver todo lo que se publica. Se borran al apagarlas y al salir.'}
      </p>
      {message && (
        <p role="alert" className="px-0.5 text-[11px] text-err">
          {message}
        </p>
      )}
    </div>
  );
}

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function formatTime(iso: string | undefined): string {
  if (iso === undefined) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : timeFormat.format(date);
}

/** Los mensajes que se han visto circular, en el panel lateral. Elegir uno lo repite en el lienzo. */
export function ExecutionList({
  executions,
  labelOf,
  selectedId,
  follow,
  onSelect,
  onFollowChange,
  spies,
}: ExecutionListProps) {
  return (
    <div className="flex flex-col gap-2 p-2">
      <div className="flex flex-col gap-1 px-0.5">
        <button
          type="button"
          aria-pressed={follow}
          onClick={() => onFollowChange(!follow)}
          className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-[13px] font-semibold transition-colors ${follow ? 'border-accent/60 bg-selected text-ink' : 'border-line text-soft hover:bg-surface hover:text-ink'}`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${follow ? 'bg-accent' : 'border border-muted'}`}
          />
          Seguir en directo
        </button>
        <p className="px-0.5 text-[11px] text-muted">Cada mensaje nuevo se anima al llegar.</p>
        {spies && <SpyToggle {...spies} />}
      </div>

      {executions.length === 0 ? (
        <p className="px-1 py-2 text-[12px] text-muted">
          Aún no se ha visto ningún mensaje. Envía uno desde el detalle de un recurso o con{' '}
          <code>pnpm demo:order</code>.
        </p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label="Ejecuciones">
          {executions.map((execution) => {
            const active = execution.id === selectedId;
            const outcome = STATUS_LABEL[executionOutcome(execution)];
            const first = firstHop(execution);
            const last = lastHop(execution);
            return (
              <li key={execution.id}>
                <button
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(execution.id)}
                  className={`flex w-full flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors ${active ? 'border-accent/60 bg-selected text-ink' : 'border-transparent text-soft hover:bg-surface hover:text-ink'}`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[13px] font-semibold">
                      {execution.correlationId ?? 'Sin identificador de correlación'}
                    </span>
                    <span className="shrink-0 text-[11px] text-muted tabular-nums">
                      {formatTime(lastHopAt(execution))}
                    </span>
                  </span>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[11px] text-muted">
                      {first && last
                        ? `${labelOf(first.from)} → ${labelOf(last.to)}`
                        : 'Sin saltos'}
                    </span>
                    <span className={`shrink-0 text-[11px] font-semibold ${outcome.className}`}>
                      {outcome.text}
                    </span>
                  </span>
                  <span className="text-[11px] text-muted">
                    {execution.hops.length} {execution.hops.length === 1 ? 'salto' : 'saltos'}
                    {hasInferred(execution) && ' · incluye saltos deducidos'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
