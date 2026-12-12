// Barra flotante para bocetar nodos y conexiones «borrador» sobre cualquier lienzo sin tocar
// LocalStack. Se pliega en una pastilla discreta cuando no se está diseñando.
import type { NodeKind } from '@pulse/shared';
import { Panel, useReactFlow } from '@xyflow/react';
import { useRef } from 'react';
import { useCanvasDraft, useDraftStore } from '../../store/draft.js';
import { useFlowStore } from '../../store/flow.js';
import { KindIcon } from './KindIcon.js';
import { KIND_STYLES, NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

const DRAFT_KINDS: readonly NodeKind[] = [
  'container',
  'app',
  'apigateway',
  'lambda',
  'topic',
  'queue',
  'eventbus',
  'schedule',
  'bucket',
  'table',
  'stream',
  'statemachine',
  'other',
];

export function DraftToolbar({
  layoutKey,
  frameRef,
}: {
  layoutKey: string;
  frameRef: React.RefObject<HTMLElement | null>;
}) {
  const { screenToFlowPosition } = useReactFlow();
  const draftMode = useDraftStore((s) => s.draftMode);
  const setDraftMode = useDraftStore((s) => s.setDraftMode);
  const addNode = useDraftStore((s) => s.addNode);
  const clearDraft = useDraftStore((s) => s.clearDraft);
  const selectNode = useFlowStore((s) => s.selectNode);
  const draft = useCanvasDraft(layoutKey);
  const total = draft.nodes.length + draft.edges.length;
  // Desplaza ligeramente cada nodo nuevo para que varios seguidos no se tapen entre sí.
  const spawnCount = useRef(0);

  const spawn = (kind: NodeKind) => {
    const rect = frameRef.current?.getBoundingClientRect();
    const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    const step = (spawnCount.current % 6) * 24;
    spawnCount.current += 1;
    const center = screenToFlowPosition({ x: cx + step, y: cy + step });
    const created = addNode(layoutKey, kind, {
      x: center.x - NODE_WIDTH / 2,
      y: center.y - NODE_HEIGHT / 2,
    });
    selectNode(created.id);
  };

  return (
    <Panel position="top-right">
      <div className="flex flex-col items-end gap-1.5">
        <button
          type="button"
          aria-expanded={draftMode}
          onClick={() => setDraftMode(!draftMode)}
          title={
            draftMode
              ? 'Cerrar la barra de borrador (las piezas siguen en el lienzo)'
              : 'Abrir herramientas para dibujar nodos y conexiones de borrador'
          }
          className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-md shadow-black/40 transition-colors ${
            draftMode
              ? 'border-warn/70 bg-panel text-warn'
              : 'border-line bg-panel text-soft hover:border-soft/50 hover:text-ink'
          }`}
        >
          <span aria-hidden="true">✎</span>
          <span>Borrador</span>
          {total > 0 && (
            <span className="rounded-full border border-dashed border-warn/60 bg-canvas px-1.5 font-mono text-[10px] text-warn">
              {total}
            </span>
          )}
        </button>

        {draftMode && (
          <div
            role="region"
            aria-label="Herramientas de borrador"
            className="w-60 rounded-xl border border-dashed border-warn/60 bg-panel/95 p-2.5 shadow-xl shadow-black/50 backdrop-blur-sm"
          >
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-warn uppercase">
              Añadir nodo borrador
            </p>
            <div className="grid grid-cols-2 gap-1">
              {DRAFT_KINDS.map((kind) => {
                const style = KIND_STYLES[kind];
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => spawn(kind)}
                    title={`Añadir ${style.name} (borrador)`}
                    className="flex cursor-pointer items-center gap-1.5 rounded-md border border-line/70 bg-surface/80 px-2 py-1.5 text-left text-[11px] font-medium text-soft transition-colors hover:border-warn/60 hover:bg-surface hover:text-ink"
                  >
                    <span
                      className="grid h-5 w-5 shrink-0 place-items-center rounded"
                      style={{ background: style.bg, color: style.fg }}
                      aria-hidden="true"
                    >
                      <KindIcon kind={kind} size={13} />
                    </span>
                    <span className="min-w-0 truncate">{style.name}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2.5 text-[11px] leading-snug text-muted">
              Arrastra desde los puntos de cualquier nodo para conectar. Los borradores son solo
              visuales y no afectan a LocalStack.
            </p>
            {total > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearDraft(layoutKey);
                  if (useFlowStore.getState().selectedNodeId?.startsWith('draft:node/')) {
                    selectNode(null);
                  }
                }}
                className="mt-2 w-full cursor-pointer rounded-md border border-err/40 bg-err/10 px-2.5 py-1.5 text-[11px] font-semibold text-err transition-colors hover:bg-err/20"
              >
                Limpiar borrador ({draft.nodes.length}n · {draft.edges.length}c)
              </button>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
