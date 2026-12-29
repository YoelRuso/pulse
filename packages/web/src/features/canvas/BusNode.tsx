// El bus de «Por eventos» (ADR 0019), plegado: una barra en medio del lienzo con los tópicos que
// tiene dentro y, sumado, lo que está pasando en ellos y en sus colas. Un tópico se elige con un clic
// para ver su detalle, aunque no tenga nodo propio.
import type { NodeKind } from '@pulse/shared';
import type { Node, NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { useFlowStore, useFoldedActivity, useNodeDimmed } from '../../store/flow.js';
import { UnfoldBusButton } from './BusFrame.js';
import { KindIcon } from './KindIcon.js';
import { KIND_STYLES } from './nodeKinds.js';
import { Ports } from './Ports.js';

export interface BusTopic {
  id: string;
  label: string;
  kind: NodeKind;
}

export type BusNodeType = Node<
  {
    label: string;
    /** «4 tópicos · 4 colas · 1 DLQ». */
    summary: string;
    /** Por donde pasan los eventos: tópicos, buses y flujos. */
    topics: BusTopic[];
    members: string[];
    dlqs: string[];
    width: number;
    height: number;
    onUnfold?: (() => void) | undefined;
  },
  'bus'
>;

/** El relleno, el icono, los huecos, los contadores y el botón. */
const FIXED_WIDTH = 460;
/** Lo que queda para los tópicos: el resumen mide unos 6,5 px por letra. Puro. */
export const topicsWidth = (width: number, label: string, summary: string) =>
  width - FIXED_WIDTH - Math.max(label.length * 8.5, summary.length * 6.5);

/** Una etiqueta en monoespaciada de 12 px: unos 7,3 px por letra, más el relleno y el hueco. */
const chipWidth = (label: string) => label.length * 7.3 + 30;
const MORE_WIDTH = 48;

/** Los tópicos cuyo nombre cabe entero en `width`; los demás se cuentan en un «+3». Puro. */
export function fitTopics<T extends { label: string }>(
  topics: readonly T[],
  width: number,
): { shown: T[]; rest: T[] } {
  let used = 0;
  let count = 0;
  for (const t of topics) {
    const next = used + chipWidth(t.label);
    // Mientras quede alguno por detrás hay que guardar sitio para el «+N».
    if (next + (count < topics.length - 1 ? MORE_WIDTH : 0) > width) break;
    used = next;
    count++;
  }
  return { shown: topics.slice(0, count), rest: topics.slice(count) };
}

function BusNodeComponent({ data }: NodeProps<BusNodeType>) {
  const live = useFoldedActivity(data.members, data.dlqs);
  const selectedId = useFlowStore((s) => s.selectedNodeId);
  const { shown, rest } = fitTopics(data.topics, topicsWidth(data.width, data.label, data.summary));
  // Las colas no tienen etiqueta: si se elige una, se marca el bus, que es donde está.
  const selected = selectedId !== null && data.members.includes(selectedId);
  const ring =
    live.activity === 'error'
      ? 'border-err ring-4 ring-err/20'
      : live.activity === 'running'
        ? 'border-accent ring-4 ring-accent/25'
        : 'border-event-line';

  return (
    <div
      className={`relative flex items-center gap-4 rounded-2xl border bg-event-bg px-5 shadow-md shadow-black/40 transition-[border-color,opacity] duration-300 ${ring} ${live.dimmed ? 'opacity-45' : ''} ${selected ? 'outline-2 outline-offset-2 outline-soft' : ''}`}
      style={{ width: data.width, height: data.height }}
    >
      <span
        className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-event text-canvas"
        aria-hidden="true"
      >
        <KindIcon kind="topic" size={24} />
      </span>
      <span className="shrink-0">
        <span className="block text-[15px] font-semibold text-ink">{data.label}</span>
        <span className="block text-xs text-muted">{data.summary}</span>
      </span>
      {/* A la izquierda: por la derecha puede quedar debajo del minimapa. */}
      {data.onUnfold && <UnfoldBusButton label={data.label} onUnfold={data.onUnfold} />}
      <span className="flex min-w-0 flex-1 justify-center gap-2 overflow-hidden p-1 font-mono text-xs">
        {shown.map((t) => (
          <TopicChip key={t.id} topic={t} />
        ))}
        {rest.length > 0 && (
          <span className="py-1 text-muted" title={rest.map((t) => t.label).join('\n')}>
            +{rest.length}
          </span>
        )}
      </span>
      {/* Ancho fijo: al llegar mensajes, los tópicos no se mueven. */}
      <span className="flex w-48 shrink-0 justify-end gap-1.5 font-mono text-[11px] whitespace-nowrap">
        {live.queued > 0 && (
          <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-muted">
            {live.queued} en cola
          </span>
        )}
        {live.inDlq > 0 && (
          <span className="rounded-full border border-err bg-canvas px-2 py-0.5 text-err">
            ⚠ {live.inDlq} en DLQ
          </span>
        )}
      </span>
      {/* Un borrador vale para todas las formas de repartir, y el bus solo existe en esta. */}
      <Ports connectable={false} />
    </div>
  );
}

/** La etiqueta de un tópico. Con un camino iluminado, solo se ven bien los tópicos por los que pasa. */
function TopicChip({ topic }: { topic: BusTopic }) {
  const selected = useFlowStore((s) => s.selectedNodeId === topic.id);
  const selectNode = useFlowStore((s) => s.selectNode);
  const dimmed = useNodeDimmed(topic.id);
  return (
    <button
      type="button"
      aria-pressed={selected}
      title={`Ver ${KIND_STYLES[topic.kind].name} ${topic.label}`}
      className={`nodrag nopan pointer-events-auto cursor-pointer rounded-full border bg-canvas/60 px-2.5 py-1 whitespace-nowrap text-event transition-[border-color,opacity] hover:border-event focus-visible:outline-2 focus-visible:outline-accent ${selected ? 'border-event' : 'border-event-line/60'} ${dimmed ? 'opacity-35' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        selectNode(topic.id);
      }}
    >
      {topic.label}
    </button>
  );
}

export const BusNode = memo(BusNodeComponent);
