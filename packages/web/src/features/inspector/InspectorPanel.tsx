// Panel de detalle del recurso seleccionado. Solo lee del almacén (la traza y la selección) y
// del grafo: no sabe si los saltos vienen de la simulación o del modo en vivo, así que se podrá
// llevar tal cual a la pestaña Detalle del panel del proyecto.
import { isExtraNodeId, type Graph, type GraphNode, type Hop, type NodeKind } from '@pulse/shared';
import { useState, type ReactNode } from 'react';
import {
  isDraftNodeId,
  useCanvasDraft,
  useDraftStore,
  type DraftEdge,
  type DraftNode,
} from '../../store/draft.js';
import { useFlowStore, useNodeService, useNodeStats } from '../../store/flow.js';
import { lastHopFor } from '../../store/trace.js';
import { KIND_STYLES, labelClass } from '../canvas/nodeKinds.js';
import { SERVICE_DOT, serviceLabel } from '../canvas/serviceHealth.js';
import { STATUS_LABEL } from '../execution/statusLabels.js';
import { CopyButton } from './CopyButton.js';
import { resourceFacts, type Fact } from './facts.js';
import { FlowSummary } from './FlowSummary.js';
import { Tabs, type TabItem } from './Tabs.js';

type TabId = 'in' | 'out' | 'resource';

const TABS: readonly TabItem<TabId>[] = [
  { id: 'in', label: 'Entrada' },
  { id: 'out', label: 'Salida' },
  { id: 'resource', label: 'Recurso' },
];

/** De dónde sale el dominio de un recurso en vivo (ADR 0011 y 0013). */
const GROUP_SOURCE = {
  config: 'fijado en pulse.config.json',
  tag: 'por su etiqueta',
  flow: 'deducido de sus conexiones',
  name: 'deducido del nombre',
} as const;

type NodeActions = ((node: GraphNode) => ReactNode) | undefined;

export function InspectorPanel({
  graph,
  nodeActions,
}: {
  graph: Graph;
  nodeActions?: NodeActions;
}) {
  const selectedId = useFlowStore((s) => s.selectedNodeId);
  const activeKey = useDraftStore((s) => s.activeKey);
  const draft = useCanvasDraft(activeKey);
  const draftNode =
    selectedId && isDraftNodeId(selectedId)
      ? draft.nodes.find((n) => n.id === selectedId)
      : undefined;
  const node = draftNode ? undefined : graph.nodes.find((n) => n.id === selectedId);
  // La pestaña se conserva al cambiar de recurso, para poder comparar varios.
  const [tab, setTab] = useState<TabId>('in');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {draftNode && activeKey ? (
        <DraftNodeEditor
          layoutKey={activeKey}
          node={draftNode}
          draftNodes={draft.nodes}
          draftEdges={draft.edges}
          graph={graph}
        />
      ) : node ? (
        <>
          <NodeDetail node={node} graph={graph} tab={tab} onTabChange={setTab} />
          {nodeActions?.(node)}
        </>
      ) : (
        <FlowSummary graph={graph} />
      )}
    </div>
  );
}

const ALL_KINDS = Object.keys(KIND_STYLES) as NodeKind[];

function DraftNodeEditor({
  layoutKey,
  node,
  draftNodes,
  draftEdges,
  graph,
}: {
  layoutKey: string;
  node: DraftNode;
  draftNodes: readonly DraftNode[];
  draftEdges: readonly DraftEdge[];
  graph: Graph;
}) {
  const updateNode = useDraftStore((s) => s.updateNode);
  const removeNode = useDraftStore((s) => s.removeNode);
  const removeEdge = useDraftStore((s) => s.removeEdge);
  const selectNode = useFlowStore((s) => s.selectNode);
  const connected = draftEdges.filter((e) => e.source === node.id || e.target === node.id);
  const labelOf = (id: string) =>
    draftNodes.find((n) => n.id === id)?.label ?? graph.nodes.find((n) => n.id === id)?.label ?? id;

  return (
    <div className="flex flex-col gap-4 px-4 py-3.5">
      <header className="border-b border-line pb-3.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted">{KIND_STYLES[node.kind].name}</p>
          <span className="rounded-full border border-dashed border-warn/70 bg-canvas px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-warn uppercase">
            Borrador
          </span>
        </div>
        <h2 className={`mt-0.5 text-base font-bold break-words ${labelClass(node.kind)}`}>
          {node.label || '(sin nombre)'}
        </h2>
        <p className="mt-1.5 text-[11px] leading-snug text-muted">
          Nodo de diseño hecho a mano: solo existe visualmente en tu navegador y no funciona ni crea
          recursos en LocalStack.
        </p>
      </header>

      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs text-soft">
          Nombre
          <input
            type="text"
            value={node.label}
            onChange={(e) => updateNode(layoutKey, node.id, { label: e.target.value })}
            className="min-h-8 rounded-md border border-line bg-canvas px-2.5 py-1 text-[13px] text-ink focus-visible:border-accent focus-visible:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs text-soft">
          Subtítulo o nota (opcional)
          <input
            type="text"
            value={node.subtitle ?? ''}
            placeholder={KIND_STYLES[node.kind].name}
            onChange={(e) => updateNode(layoutKey, node.id, { subtitle: e.target.value })}
            className="min-h-8 rounded-md border border-line bg-canvas px-2.5 py-1 text-[13px] text-ink focus-visible:border-accent focus-visible:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs text-soft">
          Tipo de recurso
          <select
            value={node.kind}
            onChange={(e) => updateNode(layoutKey, node.id, { kind: e.target.value as NodeKind })}
            className="min-h-8 rounded-md border border-line bg-canvas px-2 py-1 text-[13px] text-ink focus-visible:border-accent focus-visible:outline-none"
          >
            {ALL_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_STYLES[k].name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section aria-label="Conexiones borrador" className="border-t border-line pt-3">
        <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">
          Conexiones borrador ({connected.length})
        </h3>
        {connected.length === 0 ? (
          <p className="mt-1.5 text-xs text-muted">
            Activa «Borrador» arriba a la derecha y arrastra desde un punto a otro nodo para
            conectar.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1.5">
            {connected.map((e) => (
              <li
                key={e.id}
                className="flex items-center justify-between gap-2 rounded-md border border-dashed border-warn/40 bg-canvas/70 px-2.5 py-1.5 text-xs"
              >
                <span className="min-w-0 truncate font-mono text-soft">
                  {labelOf(e.source)} → {labelOf(e.target)}
                </span>
                <button
                  type="button"
                  onClick={() => removeEdge(layoutKey, e.id)}
                  aria-label={`Quitar conexión ${labelOf(e.source)} a ${labelOf(e.target)}`}
                  className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-muted hover:bg-err/15 hover:text-err"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="border-t border-line pt-3">
        <button
          type="button"
          onClick={() => {
            removeNode(layoutKey, node.id);
            selectNode(null);
          }}
          className="w-full cursor-pointer rounded-lg border border-err/40 bg-err/10 px-3 py-1.5 text-xs font-semibold text-err transition-colors hover:bg-err/20"
        >
          Eliminar nodo borrador
        </button>
      </div>
    </div>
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
  const source = useFlowStore((s) => s.statsSource);
  const service = useNodeService(node.id);
  // Un servicio propio de pulse.config.json: no tiene contadores, tiene salud (ADR 0013).
  const own = isExtraNodeId(node.id);
  const label = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;

  // En modo En vivo sin recorrido activo se muestran directo la salud o los contadores; cuando
  // hay una ejecución en el lienzo aparecen también Entrada y Salida como en la simulación.
  const liveResource = own ? (
    <section aria-label="Salud del servicio" className="flex flex-col gap-3">
      {service ? (
        <p className="flex items-center gap-2 text-[13px]">
          <span
            className={`h-2.5 w-2.5 rounded-full ${SERVICE_DOT[service.status]}`}
            aria-hidden="true"
          />
          {serviceLabel(service)}
        </p>
      ) : (
        <p className="text-[13px] text-muted">
          {node.resource
            ? 'Comprobando su URL de salud…'
            : 'Sin URL de salud: añade «health» a este nodo en pulse.config.json.'}
        </p>
      )}
      <p className="text-[11px] text-muted">
        Servicio declarado en pulse.config.json. Se pregunta a su URL cada cinco segundos.
      </p>
    </section>
  ) : (
    <section aria-label="Contadores en vivo" className="flex flex-col gap-3">
      <ResourceFacts facts={resourceFacts(node.kind, stats, source)} />
      <p className="text-[11px] text-muted">Leídos de LocalStack cada dos segundos.</p>
    </section>
  );

  return (
    <>
      <header className="border-b border-line px-4 py-3.5">
        <p className="text-xs text-muted">{KIND_STYLES[node.kind].name}</p>
        <h2 className={`mt-0.5 text-base font-bold break-words ${labelClass(node.kind)}`}>
          {node.label}
        </h2>
        {node.resource && (
          <p className="mt-1.5 font-mono text-[11px] break-all text-muted">{node.resource}</p>
        )}
        {node.group && (
          <p className="mt-1.5 text-xs text-muted">
            Dominio <span className="font-semibold text-soft">{node.group}</span>
            {node.groupSource && <> · {GROUP_SOURCE[node.groupSource]}</>}
          </p>
        )}
      </header>

      {source === 'live' && completed.length === 0 ? (
        <div className="px-4 py-3.5">{liveResource}</div>
      ) : (
        <Tabs label="Vista del recurso" items={TABS} active={tab} onChange={onTabChange}>
          {tab === 'resource' ? (
            source === 'live' ? (
              liveResource
            ) : (
              <ResourceFacts facts={resourceFacts(node.kind, stats, source)} />
            )
          ) : (
            <HopDetail
              hop={lastHopFor(completed, node.id, tab)}
              direction={tab}
              label={label}
              simulated={source !== 'live'}
            />
          )}
        </Tabs>
      )}
    </>
  );
}

function ResourceFacts({ facts }: { facts: readonly Fact[] }) {
  if (facts.length === 0) {
    return (
      <p className="text-[13px] text-muted">
        En vivo, por ahora solo las colas tienen contadores. Los de Lambda y SNS llegarán con
        CloudWatch.
      </p>
    );
  }
  return (
    <dl className="text-[13px]">
      {facts.map((f) => (
        <div
          key={f.label}
          className="flex justify-between gap-2 border-t border-line/60 py-2 first:border-t-0"
        >
          <dt className="text-muted">{f.label}</dt>
          <dd className="font-mono">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function HopDetail({
  hop,
  direction,
  label,
  simulated,
}: {
  hop: Hop | null;
  direction: 'in' | 'out';
  label: (id: string) => string;
  simulated: boolean;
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
      {simulated && (
        <p className="text-[11px] text-muted">
          Nombres de campo provisionales: el sobre común está pendiente de decidir.
        </p>
      )}
    </div>
  );
}
