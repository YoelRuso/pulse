// Panel de detalle del recurso seleccionado. Solo lee del almacén (la traza y la selección) y
// del grafo: no sabe si los saltos vienen de la simulación o del modo en vivo, así que se podrá
// llevar tal cual al panel derecho de la app de escritorio.
import type { Graph, GraphNode, Hop } from '@pulse/shared';
import { useEffect, useState } from 'react';
import { useFlowStore, useNodeStats } from '../../store/flow.js';
import { lastHopFor } from '../../store/trace.js';
import { KIND_STYLES } from '../canvas/nodeKinds.js';
import { STATUS_LABEL } from '../execution/statusLabels.js';
import { resourceFacts } from './facts.js';
import { Tabs, type TabItem } from './Tabs.js';

type TabId = 'in' | 'out' | 'resource';

const TABS: readonly TabItem<TabId>[] = [
  { id: 'in', label: 'Entrada' },
  { id: 'out', label: 'Salida' },
  { id: 'resource', label: 'Recurso' },
];

export function InspectorPanel({ graph }: { graph: Graph }) {
  const selectedId = useFlowStore((s) => s.selectedNodeId);
  const node = graph.nodes.find((n) => n.id === selectedId);
  // La pestaña se conserva al cambiar de recurso, para poder comparar varios.
  const [tab, setTab] = useState<TabId>('in');

  return (
    <aside
      aria-label="Detalle del recurso"
      className="flex min-h-0 flex-col border-line bg-panel max-lg:border-t lg:border-l"
    >
      {node ? (
        <NodeDetail node={node} graph={graph} tab={tab} onTabChange={setTab} />
      ) : (
        <p className="p-4 text-[13px] text-muted">
          Selecciona un recurso en el lienzo o una fila de la ejecución para ver sus mensajes.
        </p>
      )}
    </aside>
  );
}

function NodeDetail({
  node,
  graph,
  tab,
  onTabChange,
}: {
  node: GraphNode;
  graph: Graph;
  tab: TabId;
  onTabChange: (tab: TabId) => void;
}) {
  const completed = useFlowStore((s) => s.completed);
  const stats = useNodeStats(node.id);
  const label = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;

  return (
    <>
      <header className="border-b border-line px-4 py-3.5">
        <p className="text-xs text-muted">{KIND_STYLES[node.kind].name}</p>
        <h2 className="mt-0.5 text-base font-bold">{node.label}</h2>
        {node.resource && (
          <p className="mt-1.5 font-mono text-[11px] break-all text-muted">{node.resource}</p>
        )}
      </header>

      <Tabs label="Vista del recurso" items={TABS} active={tab} onChange={onTabChange}>
        {tab === 'resource' ? (
          <dl className="text-[13px]">
            {resourceFacts(node.kind, stats).map((f) => (
              <div
                key={f.label}
                className="flex justify-between gap-2 border-t border-line/60 py-2 first:border-t-0"
              >
                <dt className="text-muted">{f.label}</dt>
                <dd className="font-mono">{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <HopDetail hop={lastHopFor(completed, node.id, tab)} direction={tab} label={label} />
        )}
      </Tabs>
    </>
  );
}

function HopDetail({
  hop,
  direction,
  label,
}: {
  hop: Hop | null;
  direction: 'in' | 'out';
  label: (id: string) => string;
}) {
  if (!hop) {
    return (
      <p className="text-[13px] text-muted">
        Este recurso aún no ha {direction === 'in' ? 'recibido' : 'enviado'} mensajes en esta
        ejecución.
      </p>
    );
  }
  const status = STATUS_LABEL[hop.status];
  const body =
    hop.message === undefined
      ? null
      : typeof hop.message === 'string'
        ? hop.message
        : JSON.stringify(hop.message, null, 2);

  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-[13px] text-soft">
        {label(hop.from)} → {label(hop.to)} · <span className="font-mono">{hop.transport}</span> ·{' '}
        <span className={`font-semibold ${status.className}`}>{status.text}</span>
      </p>
      {hop.stateChange && (
        <p className="rounded-md border border-accent/40 bg-selected px-2.5 py-2 text-xs text-soft">
          Estado del recurso: <span className="font-mono text-accent">{hop.stateChange}</span>
        </p>
      )}
      {body === null ? (
        <p className="text-[13px] text-muted">Sin contenido: este salto no trae el mensaje.</p>
      ) : (
        <div className="relative">
          <CopyButton text={body} />
          <pre className="overflow-x-auto rounded-lg border border-line bg-canvas p-3 font-mono text-xs leading-relaxed text-soft">
            {body}
          </pre>
        </div>
      )}
      <p className="text-[11px] text-muted">
        Nombres de campo provisionales: el sobre común está pendiente de decidir.
      </p>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  // La API del portapapeles solo existe en contextos seguros (https, localhost, Electron).
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  if (!clipboard) return null;

  return (
    <button
      type="button"
      onClick={() => {
        clipboard.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
      className="absolute top-2 right-2 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-semibold text-soft hover:text-ink"
    >
      <span aria-live="polite">{copied ? 'Copiado' : 'Copiar'}</span>
    </button>
  );
}
