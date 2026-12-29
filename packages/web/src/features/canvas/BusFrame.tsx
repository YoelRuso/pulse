// El bus de «Por eventos» desplegado (ADR 0019): el marco con una línea por tópico (`busLayout.ts`) y,
// encima, como nodos, los tópicos y las colas. El marco va por debajo de las conexiones.
import type { NodeKind } from '@pulse/shared';
import type { Node, NodeProps } from '@xyflow/react';
import { memo } from 'react';
import {
  useEdgesDimmed,
  useFlowStore,
  useNodeActivity,
  useNodeDimmed,
  useNodeStats,
} from '../../store/flow.js';
import { litReach, type BusItem, type BusLane } from './busLayout.js';
import { UnfoldIcon } from './FoldedNode.js';
import { KindIcon } from './KindIcon.js';
import { Ports } from './Ports.js';

export type BusFrameType = Node<
  {
    label: string;
    lanes: BusLane[];
    /** Donde empieza el marco: las líneas vienen en coordenadas del lienzo. */
    x: number;
    width: number;
    height: number;
    onFold?: (() => void) | undefined;
  },
  'busframe'
>;

function BusFrameComponent({ data }: NodeProps<BusFrameType>) {
  return (
    <div
      className="relative rounded-2xl border border-event-line bg-event-bg"
      style={{ width: data.width, height: data.height }}
    >
      <svg
        width={data.width}
        height={data.height}
        viewBox={`${data.x} 0 ${data.width} ${data.height}`}
        className="absolute inset-0"
        aria-hidden="true"
      >
        {data.lanes.map((lane) => (
          <Lane key={lane.id} lane={lane} />
        ))}
      </svg>
      <div className="absolute top-4 left-5 flex items-center gap-3">
        <p className="text-[15px] font-semibold text-ink">{data.label}</p>
        {data.onFold && (
          <button
            type="button"
            aria-label={`Plegar ${data.label}`}
            className="nodrag nopan pointer-events-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-event-line bg-canvas/50 px-2.5 py-1 text-xs font-semibold text-soft transition-colors hover:border-event hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
            onClick={(e) => {
              e.stopPropagation();
              data.onFold?.();
            }}
          >
            Plegar
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * La línea de un tópico, con un punto donde se conecta algo. Con un camino iluminado, la línea se
 * enciende solo hasta su última conexión de ese camino.
 */
function Lane({ lane }: { lane: BusLane }) {
  const reach = useFlowStore((s) => litReach(s, lane));
  return (
    <g stroke={lane.color} fill={lane.color}>
      <path
        d={`M ${lane.x1} ${lane.y} H ${lane.x2}`}
        strokeWidth={3}
        className={`transition-opacity duration-300 ${reach < lane.x2 ? 'opacity-20' : ''}`}
      />
      {reach > lane.x1 && reach < lane.x2 && (
        <path d={`M ${lane.x1} ${lane.y} H ${reach}`} strokeWidth={3} />
      )}
      {lane.taps.map((tap) => (
        <Tap key={tap.x} tap={tap} y={lane.y} />
      ))}
    </g>
  );
}

function Tap({ tap, y }: { tap: BusLane['taps'][number]; y: number }) {
  const dimmed = useEdgesDimmed(tap.keys);
  return (
    <circle
      cx={tap.x}
      cy={y}
      r={5}
      className={`transition-opacity duration-300 ${dimmed ? 'opacity-20' : ''}`}
    />
  );
}

export const BusFrame = memo(BusFrameComponent);

export type BusItemType = Node<
  { label: string; subtitle?: string | undefined; kind: NodeKind; item: BusItem },
  'busitem'
>;

function BusItemComponent({ id, data }: NodeProps<BusItemType>) {
  const { item } = data;
  const selected = useFlowStore((s) => s.selectedNodeId === id);
  const stats = useNodeStats(id);
  const activity = useNodeActivity(id);
  const dimmed = useNodeDimmed(id);
  const isDlq = item.role === 'dlq';
  const alert = item.dlq && stats.queued > 0;
  const received = stats.received || stats.sent;
  const border =
    activity === 'error'
      ? 'border-err ring-4 ring-err/20'
      : activity === 'running'
        ? 'border-accent ring-4 ring-accent/25'
        : received > 0
          ? 'border-ok/70 ring-2 ring-ok/15'
          : '';
  return (
    <div
      className={`relative flex items-center gap-2 rounded-[10px] border bg-canvas px-2.5 font-mono transition-[border-color,opacity] duration-300 ${item.orphan ? 'border-dashed' : ''} ${border} ${dimmed ? 'opacity-45' : ''} ${selected ? 'outline-2 outline-offset-2 outline-soft' : ''}`}
      style={{
        width: item.width,
        height: item.height,
        ...(border === '' ? { borderColor: item.color } : {}),
      }}
      title={[
        data.label,
        data.subtitle,
        item.orphan ? 'No se sabe quién la lee' : undefined,
        item.role === 'topic' ? undefined : `${stats.queued} en cola`,
        stats.inFlight > 0 ? `${stats.inFlight} en proceso` : undefined,
      ]
        .filter(Boolean)
        .join('\n')}
    >
      <span className="shrink-0" style={{ color: item.color }} aria-hidden="true">
        <KindIcon kind={data.kind} size={isDlq ? 13 : 17} />
      </span>
      <span
        // En dos líneas: los nombres de un mismo servicio solo se distinguen por el final.
        className={`line-clamp-2 min-w-0 flex-1 font-semibold text-ink ${isDlq ? 'text-[9.5px] leading-[11px]' : 'text-[11px] leading-[13px]'}`}
      >
        {data.label}
      </span>
      {item.role === 'topic'
        ? received > 0 && <span className="shrink-0 text-[11px] text-ok">✓ {received}</span>
        : (stats.queued > 0 || !item.dlq) && (
            <span
              className={`shrink-0 text-[11px] ${alert ? 'rounded-full bg-err px-1.5 font-semibold text-canvas' : ''}`}
              style={alert ? undefined : { color: item.color }}
            >
              {stats.queued}
              <span className="sr-only"> en cola</span>
            </span>
          )}
      <Ports />
    </div>
  );
}

export const BusItemNode = memo(BusItemComponent);

/** El botón que despliega el bus plegado. */
export function UnfoldBusButton({ label, onUnfold }: { label: string; onUnfold: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Desplegar ${label}`}
      className="nodrag nopan pointer-events-auto flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-event-line bg-canvas/50 px-3 py-1.5 text-xs font-semibold text-soft transition-colors hover:border-event hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
      onClick={(e) => {
        e.stopPropagation();
        onUnfold();
      }}
    >
      <UnfoldIcon />
      Desplegar
    </button>
  );
}
