// Lo que enseña el panel del proyecto cuando no hay nada elegido: un resumen del recorrido en
// curso (pasos, recursos implicados y el último fallo) con accesos directos a cada recurso. Sale
// de la traza del almacén, así que vale igual en simulación que en vivo.
import type { Graph } from '@pulse/shared';
import { useMemo } from 'react';
import { useFlowStore } from '../../store/flow.js';
import { summarizeTrace } from '../../store/trace.js';
import { useWorkbenchStore } from '../../store/workbench.js';
import { KindIcon } from '../canvas/KindIcon.js';
import { KIND_STYLES, labelClass } from '../canvas/nodeKinds.js';
import { STATUS_LABEL } from '../execution/statusLabels.js';

const HINT = 'Selecciona un recurso en el lienzo o una fila de la ejecución para ver sus mensajes.';

export function FlowSummary({ graph }: { graph: Graph }) {
  const completed = useFlowStore((s) => s.completed);
  const inFlight = useFlowStore((s) => s.inFlight);
  const selectNode = useFlowStore((s) => s.selectNode);
  const focusNode = useWorkbenchStore((s) => s.focusNode);
  const summary = useMemo(() => summarizeTrace(completed, inFlight), [completed, inFlight]);
  const nodeOf = (id: string) => graph.nodes.find((n) => n.id === id);
  const label = (id: string) => nodeOf(id)?.label ?? id;

  const go = (id: string) => {
    focusNode(id);
    selectNode(id);
  };

  if (summary.steps === 0) {
    return (
      <div className="p-4 text-[13px] text-muted">
        <p>{HINT}</p>
        <p className="mt-3">Cuando pase un mensaje, aquí verás un resumen del recorrido.</p>
      </div>
    );
  }

  const failure = summary.lastFailure;
  return (
    <div className="flex flex-col gap-4 p-4 text-[13px]">
      <section aria-labelledby="summary-title">
        <h2
          id="summary-title"
          className="text-xs font-semibold tracking-wider text-muted uppercase"
        >
          Recorrido actual
        </h2>
        <dl className="mt-2 grid grid-cols-3 gap-2">
          {[
            { label: 'Pasos', value: summary.steps },
            { label: 'Recursos', value: summary.resources.length },
            { label: 'Fallos', value: summary.failures },
          ].map((f) => (
            <div key={f.label} className="rounded-lg border border-line bg-surface px-3 py-2">
              <dt className="text-[11px] text-muted">{f.label}</dt>
              <dd
                className={`font-mono text-lg font-semibold ${f.label === 'Fallos' && f.value > 0 ? 'text-err' : 'text-ink'}`}
              >
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {failure && (
        <section aria-labelledby="failure-title">
          <h2
            id="failure-title"
            className="text-xs font-semibold tracking-wider text-muted uppercase"
          >
            Último fallo
          </h2>
          <button
            type="button"
            onClick={() => go(failure.to)}
            className="mt-2 w-full rounded-lg border border-err/40 bg-err/10 px-3 py-2 text-left transition-colors hover:border-err/70"
          >
            <span className="block text-ink">
              {label(failure.from)} → {label(failure.to)}
            </span>
            <span className="mt-0.5 flex gap-2 font-mono text-xs">
              <span className={STATUS_LABEL[failure.status].className}>
                {STATUS_LABEL[failure.status].text}
              </span>
              <span className="text-muted">{failure.event ?? failure.transport}</span>
            </span>
          </button>
        </section>
      )}

      <section aria-labelledby="resources-title">
        <h2
          id="resources-title"
          className="text-xs font-semibold tracking-wider text-muted uppercase"
        >
          Recursos implicados
        </h2>
        <ul className="mt-1.5">
          {summary.resources.map((id) => {
            const node = nodeOf(id);
            const kind = KIND_STYLES[node?.kind ?? 'other'];
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => go(id)}
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-soft transition-colors hover:bg-surface hover:text-ink"
                >
                  <span
                    aria-hidden="true"
                    className="grid h-6 w-6 shrink-0 place-items-center rounded"
                    style={{ background: kind.bg, color: kind.fg }}
                  >
                    <KindIcon kind={node?.kind ?? 'other'} size={14} />
                  </span>
                  <span className={`min-w-0 truncate ${labelClass(node?.kind ?? 'other')}`}>
                    {label(id)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="text-xs text-muted">{HINT}</p>
    </div>
  );
}
