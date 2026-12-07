// Todos los recursos del grafo en una lista con buscador. Es la forma de llegar a un recurso sin
// recorrer el lienzo: con teclado, con lector de pantalla o cuando hay muchos nodos.
import type { Graph } from '@pulse/shared';
import { useId, useMemo, useState } from 'react';
import { useFlowStore } from '../../store/flow.js';
import { useWorkbenchStore } from '../../store/workbench.js';
import { KindIcon } from '../canvas/KindIcon.js';
import { KIND_STYLES, labelClass } from '../canvas/nodeKinds.js';
import { filterResources } from './filterResources.js';

export function ResourceList({ graph }: { graph: Graph }) {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => filterResources(graph.nodes, query), [graph, query]);
  const total = groups.reduce((n, g) => n + g.nodes.length, 0);
  const selectedId = useFlowStore((s) => s.selectedNodeId);
  const selectNode = useFlowStore((s) => s.selectNode);
  const focusNode = useWorkbenchStore((s) => s.focusNode);
  const showDetail = useWorkbenchStore((s) => s.showDetail);
  const inputId = useId();

  const pick = (id: string) => {
    selectNode(id);
    focusNode(id);
    showDetail();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line p-2">
        <label htmlFor={inputId} className="sr-only">
          Buscar recurso
        </label>
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nombre, tipo o ARN"
          className="w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-[13px] text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-accent"
        />
        <p className="mt-1.5 px-0.5 text-[11px] text-muted" aria-live="polite">
          {total === graph.nodes.length
            ? `${total} recursos`
            : `${total} de ${graph.nodes.length} recursos`}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {graph.nodes.length === 0 ? (
          <p className="px-1 py-2 text-[13px] text-muted">Todavía no hay recursos.</p>
        ) : groups.length === 0 ? (
          <p className="px-1 py-2 text-[13px] text-muted">Ningún recurso coincide con «{query}».</p>
        ) : (
          groups.map((g) => (
            <section key={g.kind} aria-labelledby={`${inputId}-${g.kind}`} className="mb-2">
              <h3
                id={`${inputId}-${g.kind}`}
                className="px-1 py-1 text-[11px] font-semibold tracking-wide text-muted uppercase"
              >
                {g.name} <span className="font-normal">({g.nodes.length})</span>
              </h3>
              <ul>
                {g.nodes.map((n) => {
                  const kind = KIND_STYLES[n.kind];
                  const selected = n.id === selectedId;
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => pick(n.id)}
                        title={n.label}
                        className={`flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] transition-colors ${selected ? 'bg-selected text-ink' : 'text-soft hover:bg-surface hover:text-ink'}`}
                      >
                        <span
                          aria-hidden="true"
                          className="grid h-6 w-6 shrink-0 place-items-center rounded"
                          style={{ background: kind.bg, color: kind.fg }}
                        >
                          <KindIcon kind={n.kind} size={14} />
                        </span>
                        {/* Dos líneas antes de cortar: «Órdenes de mantenimiento» y «Órdenes de
                            recolocación» se distinguen aunque el panel sea estrecho. */}
                        <span className={`line-clamp-2 break-words ${labelClass(n.kind)}`}>
                          {n.label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
