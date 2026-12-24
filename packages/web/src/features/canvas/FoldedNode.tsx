// Tarjeta de una caja plegada (ADR 0015): el nombre del servicio o dominio, qué tiene dentro y lo
// que está pasando en ella, sumado. Un clic la despliega. Las conexiones de sus recursos llegan a
// sus puntos de conexión, juntas (`collapse.ts`).
import type { Node, NodeProps } from '@xyflow/react';
import { Ports } from './Ports.js';
import { memo } from 'react';
import { useFoldedActivity } from '../../store/flow.js';
import { FOLDED_HEIGHT, FOLDED_WIDTH } from './layout.js';
import { foldedServiceNote, SERVICE_TEXT } from './serviceHealth.js';

export type FoldedNodeType = Node<
  {
    label: string;
    note?: string | undefined;
    /** «3 colas · 3 DLQ · 1 Lambda». */
    summary: string;
    /** Los recursos que tiene dentro, para sumar su actividad. */
    members: string[];
    /** Cuáles de ellos son DLQ: un mensaje ahí es un aviso. */
    dlqs: string[];
    /** Abre la caja para volver a ver sus recursos. */
    onUnfold?: (() => void) | undefined;
  },
  'folded'
>;

function FoldedNodeComponent({ data }: NodeProps<FoldedNodeType>) {
  const live = useFoldedActivity(data.members, data.dlqs);
  const service = foldedServiceNote(live.failing, live.unreachable);
  const ring =
    live.activity === 'error'
      ? 'border-err ring-4 ring-err/20'
      : live.activity === 'running'
        ? 'border-accent ring-4 ring-accent/25'
        : live.count > 0
          ? 'border-ok/70 ring-2 ring-ok/15'
          : 'border-[#525c69]';

  return (
    <div
      className={`relative flex cursor-grab flex-col justify-center gap-1 rounded-xl border bg-surface px-4 shadow-md shadow-black/40 transition-[border-color,opacity] duration-300 active:cursor-grabbing ${ring} ${live.dimmed ? 'opacity-45' : ''}`}
      style={{ width: FOLDED_WIDTH, height: FOLDED_HEIGHT }}
      title={`${data.label}: ${data.summary}. Arrastra para mover; doble clic o ＋ para desplegar`}
    >
      {live.activity === 'running' && (
        <span
          className="node-glow pointer-events-none absolute -inset-2 rounded-2xl border-2 border-accent/60"
          aria-hidden="true"
        />
      )}
      {/* Dos capas detrás: se lee como un montón de recursos, no como uno. */}
      <span
        className="pointer-events-none absolute inset-x-2 -bottom-1.5 -z-10 h-3 rounded-b-xl border border-t-0 border-[#525c69] bg-surface"
        aria-hidden="true"
      />
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate text-xs font-semibold tracking-wide text-soft uppercase">
          {data.label}
        </span>
        {data.note && (
          <span className="min-w-0 truncate text-[10px] text-muted italic">{data.note}</span>
        )}
        {data.onUnfold && (
          <button
            type="button"
            aria-label={`Desplegar ${data.label}`}
            title={`Desplegar ${data.label}`}
            className="nodrag nopan ml-auto grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded text-muted transition-colors hover:bg-panel hover:text-ink"
            onClick={(e) => {
              e.stopPropagation();
              data.onUnfold?.();
            }}
          >
            <span aria-hidden="true">＋</span>
          </button>
        )}
      </span>
      <span className="flex text-[11px] text-muted">
        <span className="truncate">{data.summary}</span>
        {service && (
          <span className="shrink-0 whitespace-pre">
            {' · '}
            <span className={SERVICE_TEXT[service.state]}>{service.text}</span>
          </span>
        )}
      </span>
      <span className="flex gap-1.5 font-mono text-[10px]">
        {live.count > 0 && <span className="text-ok">✓ {live.count}</span>}
        {live.errors > 0 && <span className="text-err">✕ {live.errors}</span>}
        {live.queued > 0 && <span className="text-muted">{live.queued} en cola</span>}
        {live.inDlq > 0 && (
          <span className="rounded-full border border-err px-1.5 text-err">
            ⚠ {live.inDlq} en DLQ
          </span>
        )}
      </span>
      <Ports />
    </div>
  );
}

export const FoldedNode = memo(FoldedNodeComponent);
