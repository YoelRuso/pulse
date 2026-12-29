// Una caja plegada (ADR 0015), como una carpeta de iconos: un cuadrado con un icono por cada tipo de
// recurso que tiene dentro y su nombre debajo. Lo que está pasando en ella, sumado, asoma por el
// borde. Un clic la despliega. Las conexiones de sus recursos llegan a sus puntos de conexión,
// juntas (`collapse.ts`).
import type { Node, NodeProps } from '@xyflow/react';
import { Ports } from './Ports.js';
import { memo } from 'react';
import { useFoldedActivity } from '../../store/flow.js';
import { fitKinds, groupText, type KindGroup } from './collapse.js';
import { KindIcon } from './KindIcon.js';
import {
  FOLDED_LABEL_GAP,
  FOLDED_LABEL_HEIGHT,
  FOLDED_LABEL_WIDTH,
  FOLDED_SIZE,
  KIND_STYLES,
} from './nodeKinds.js';
import { foldedServiceNote, SERVICE_TEXT } from './serviceHealth.js';

export type FoldedNodeType = Node<
  {
    label: string;
    note?: string | undefined;
    /** Qué tiene dentro, por tipo: un icono para cada uno. */
    kinds: KindGroup[];
    /** Lo mismo con palabras: «3 colas · 1 Lambda · 3 DLQ». */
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

/** Los iconos que caben: dos filas de dos. */
const MAX_KINDS = 4;

const PILL = 'rounded-full border bg-canvas px-1.5 py-px';

function FoldedNodeComponent({ data }: NodeProps<FoldedNodeType>) {
  const live = useFoldedActivity(data.members, data.dlqs);
  const service = foldedServiceNote(live.failing, live.unreachable);
  const { shown, rest } = fitKinds(data.kinds, MAX_KINDS);
  const single = data.kinds.length === 1;
  // Con tres contadores o más no caben las palabras: solo el símbolo y el número.
  const compact =
    [live.count, live.errors, live.queued, live.inDlq].filter((n) => n > 0).length > 2;
  const ring =
    live.activity === 'error'
      ? 'border-err ring-4 ring-err/20'
      : live.activity === 'running'
        ? 'border-accent ring-4 ring-accent/25'
        : live.count > 0
          ? 'border-ok/70 ring-2 ring-ok/15'
          : 'border-[#525c69]';
  const title = [
    `${data.label}: ${data.summary}`,
    data.note,
    service?.text,
    'Arrastra para mover; doble clic para desplegar',
  ];

  return (
    <div
      className={`relative grid cursor-grab place-content-center rounded-[20px] border bg-surface shadow-md shadow-black/40 transition-[border-color,opacity] duration-300 active:cursor-grabbing ${ring} ${live.dimmed ? 'opacity-45' : ''}`}
      style={{ width: FOLDED_SIZE, height: FOLDED_SIZE }}
      title={title.filter(Boolean).join('\n')}
    >
      {live.activity === 'running' && (
        <span
          className="node-glow pointer-events-none absolute -inset-2 rounded-[26px] border-2 border-accent/60"
          aria-hidden="true"
        />
      )}
      {/* Decorativos: el lienzo ya anuncia la tarjeta con su resumen (`ariaLabel`). */}
      <span className={`grid gap-1.5 ${single ? '' : 'grid-cols-2'}`} aria-hidden="true">
        {shown.map((g) => (
          <KindTile
            key={g.dlq ? 'dlq' : g.kind}
            group={g}
            large={single}
            alert={g.dlq && live.inDlq > 0}
          />
        ))}
        {rest.length > 0 && (
          <span
            className="grid h-9 w-9 place-items-center rounded-[9px] border border-line bg-canvas font-mono text-xs font-semibold text-soft"
            title={rest.map(groupText).join(' · ')}
          >
            +{rest.length}
          </span>
        )}
      </span>
      {data.onUnfold && (
        <button
          type="button"
          aria-label={`Desplegar ${data.label}`}
          title={`Desplegar ${data.label}`}
          className="nodrag nopan absolute -top-2.5 -right-2.5 grid h-6 w-6 cursor-pointer place-items-center rounded-md border border-line bg-panel text-soft transition-colors hover:border-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
          onClick={(e) => {
            e.stopPropagation();
            data.onUnfold?.();
          }}
        >
          <UnfoldIcon />
        </button>
      )}
      {/* Sobre el borde, como los contadores de una cola: al llegar mensajes no se mueve nada. */}
      <span className="absolute inset-x-0 -bottom-2.5 flex justify-center gap-1 font-mono text-[10px] whitespace-nowrap">
        {live.count > 0 && <span className={`${PILL} border-ok/70 text-ok`}>✓ {live.count}</span>}
        {live.errors > 0 && <span className={`${PILL} border-err text-err`}>✕ {live.errors}</span>}
        {live.queued > 0 && (
          <span
            className={`${PILL} flex items-center gap-1 border-line text-muted`}
            title={`${live.queued} en cola`}
          >
            {compact && <KindIcon kind="queue" size={11} />}
            {live.queued}
            {!compact && ' en cola'}
          </span>
        )}
        {live.inDlq > 0 && (
          <span className={`${PILL} border-err text-err`} title={`${live.inDlq} en DLQ`}>
            ⚠ {live.inDlq}
            {!compact && ' en DLQ'}
          </span>
        )}
      </span>
      {/* El nombre, en dos líneas; si hay algo más que decir, una para cada cosa. */}
      <span
        className="absolute top-full left-1/2 block -translate-x-1/2 overflow-hidden text-center leading-[18px]"
        style={{
          width: FOLDED_LABEL_WIDTH,
          height: FOLDED_LABEL_HEIGHT,
          marginTop: FOLDED_LABEL_GAP,
        }}
      >
        <span
          className={`text-[15px] font-semibold text-balance text-ink ${service || data.note ? 'block truncate' : 'line-clamp-2'}`}
        >
          {data.label}
        </span>
        {service ? (
          <span className={`block truncate text-xs ${SERVICE_TEXT[service.state]}`}>
            {service.short}
          </span>
        ) : (
          data.note && <span className="block truncate text-xs text-muted italic">{data.note}</span>
        )}
      </span>
      <Ports />
    </div>
  );
}

/**
 * Un tipo de recurso: su icono sobre su color y, si hay varios, cuántos. La DLQ va hueca, para no
 * confundirla con una cola, y se rellena de rojo cuando le llega algo.
 */
function KindTile({ group, large, alert }: { group: KindGroup; large: boolean; alert: boolean }) {
  const { fg, bg } = KIND_STYLES[group.kind];
  const hollow = group.dlq && !alert;
  return (
    <span
      className={`relative grid place-content-center place-items-center ${large ? 'h-16 w-16 rounded-[14px]' : 'h-9 w-9 rounded-[9px]'} ${alert ? 'bg-err text-canvas' : hollow ? 'border' : 'text-canvas'}`}
      style={alert ? undefined : hollow ? { background: bg, color: fg } : { background: fg }}
      title={groupText(group)}
    >
      <KindIcon kind={group.kind} size={large ? 40 : group.dlq ? 18 : 22} />
      {group.dlq && <span className="font-mono text-[9px] leading-none font-semibold">DLQ</span>}
      {group.count > 1 && (
        <span className="absolute -right-1 -bottom-1 grid h-4 min-w-4 place-items-center rounded-full border border-surface bg-ink px-1 font-mono text-[10px] leading-none font-semibold text-canvas">
          {group.count}
        </span>
      )}
    </span>
  );
}

/** Flechas hacia fuera: la tarjeta se abre. */
export const UnfoldIcon = () => (
  <svg
    width={14}
    height={14}
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3.5h4.5V8M16.5 3.5l-5 5M8 16.5H3.5V12M3.5 16.5l5-5" />
  </svg>
);

export const FoldedNode = memo(FoldedNodeComponent);
