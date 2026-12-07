// Tabla de la ejecución: un salto por fila, a partir de la traza del almacén. Saltar a un paso es
// cosa de la simulación, así que llega como callback opcional; en vivo la tabla solo se lee.
import type { Graph } from '@pulse/shared';
import { useEffect, useRef, type ReactNode } from 'react';
import { useFlowStore } from '../../store/flow.js';
import { toRows } from '../../store/trace.js';
import { STATUS_LABEL } from './statusLabels.js';

export function ExecutionLog({
  graph,
  total,
  correlationId,
  summary,
  emptyText,
  onPickRow,
  announce = true,
}: {
  graph: Graph;
  /** Número total de pasos, si se conoce (en simulación sí; en vivo no). */
  total?: number;
  correlationId?: string;
  /** Explicación del paso actual, si la fuente la da. */
  summary?: ReactNode;
  emptyText: string;
  onPickRow?: (index: number) => void;
  /**
   * Si se anuncia el paso a los lectores de pantalla. Mientras se reproduce seguido conviene
   * apagarlo: un anuncio por segundo tapa todo lo demás.
   */
  announce?: boolean;
}) {
  const completed = useFlowStore((s) => s.completed);
  const inFlight = useFlowStore((s) => s.inFlight);
  const selectNode = useFlowStore((s) => s.selectNode);
  const rows = toRows(completed, inFlight);
  const current = rows.length - 1;
  const label = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;

  // La fila actual siempre a la vista. Se mueve solo el contenedor de la tabla: scrollIntoView
  // también movería la página, y en pantallas estrechas la página hace scroll.
  const scroller = useRef<HTMLDivElement>(null);
  const currentRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    const box = scroller.current;
    const row = currentRow.current;
    if (!box || !row) return;
    const header = box.querySelector('thead')?.offsetHeight ?? 0;
    const top = row.offsetTop - header;
    const bottom = row.offsetTop + row.offsetHeight - box.clientHeight;
    if (box.scrollTop > top) box.scrollTop = top;
    else if (box.scrollTop < bottom) box.scrollTop = bottom;
  }, [current]);

  const pick = (index: number, to: string) => {
    onPickRow?.(index);
    selectNode(to);
  };

  return (
    <section aria-labelledby="execution-title" className="border-t border-line bg-panel">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line px-4 py-2.5">
        <h2
          id="execution-title"
          className="text-xs font-semibold tracking-wider text-muted uppercase"
        >
          Ejecución
          {correlationId && <span className="font-mono normal-case"> · {correlationId}</span>}
        </h2>
        {total !== undefined && (
          <span className="font-mono text-xs text-muted">
            Paso {rows.length} de {total}
          </span>
        )}
        <div
          className="min-w-0 flex-1 text-[13px] text-soft"
          aria-live={announce ? 'polite' : 'off'}
        >
          {summary}
        </div>
      </header>

      {/* Alto fijo: si creciera al empezar un recorrido, el lienzo encogería y el reproductor
          taparía los recursos de abajo. */}
      <div ref={scroller} className="relative h-40 overflow-auto">
        {rows.length === 0 ? (
          <p className="px-4 py-3.5 text-[13px] text-muted">{emptyText}</p>
        ) : (
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="sticky top-0 bg-panel text-[11px] text-muted uppercase">
              <tr>
                <th scope="col" className="w-10 px-4 py-1.5 font-medium">
                  #
                </th>
                <th scope="col" className="py-1.5 font-medium">
                  Ruta
                </th>
                <th scope="col" className="py-1.5 font-medium">
                  Transporte
                </th>
                <th scope="col" className="py-1.5 font-medium">
                  Evento
                </th>
                <th scope="col" className="w-24 py-1.5 pr-4 font-medium">
                  Estado
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ index, hop, status }) => {
                const isCurrent = index === current;
                const route = `${label(hop.from)} → ${label(hop.to)}`;
                return (
                  <tr
                    key={index}
                    ref={isCurrent ? currentRow : undefined}
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={onPickRow ? () => pick(index, hop.to) : undefined}
                    className={`border-t border-line/50 ${isCurrent ? 'bg-selected' : ''} ${onPickRow ? 'cursor-pointer hover:bg-surface' : ''}`}
                  >
                    <td className="px-4 py-2 font-mono text-xs text-muted">
                      {String(index + 1).padStart(2, '0')}
                    </td>
                    <td className="py-2">
                      {onPickRow ? (
                        <button
                          type="button"
                          className="text-left hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            pick(index, hop.to);
                          }}
                        >
                          {route}
                        </button>
                      ) : (
                        route
                      )}
                    </td>
                    <td className="py-2 font-mono text-xs text-soft">
                      {hop.transport}
                      {hop.evidence === 'inferred' && (
                        <span
                          className="ml-1.5 font-sans text-[11px] text-muted"
                          title="Pulse lo deduce del grafo: el mensaje no nombra este paso"
                        >
                          (deducido)
                        </span>
                      )}
                    </td>
                    <td className="py-2 font-mono text-xs text-warn">{hop.event ?? '—'}</td>
                    <td
                      className={`py-2 pr-4 text-xs font-semibold ${STATUS_LABEL[status].className}`}
                    >
                      {STATUS_LABEL[status].text}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
