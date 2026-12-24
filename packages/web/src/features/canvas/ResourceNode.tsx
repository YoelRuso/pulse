import type { NodeKind } from '@pulse/shared';
import type { Node, NodeProps } from '@xyflow/react';
import { Ports } from './Ports.js';
import { memo } from 'react';
import {
  useFlowStore,
  useNodeActivity,
  useNodeDimmed,
  useNodeService,
  useNodeStats,
} from '../../store/flow.js';
import { KindIcon } from './KindIcon.js';
import { KIND_STYLES, labelClass, NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';
import { SERVICE_DOT, SERVICE_TEXT, serviceLabel, serviceState } from './serviceHealth.js';

export type ResourceNodeData = {
  label: string;
  subtitle: string | undefined;
  kind: NodeKind;
  /** Cola de mensajes fallidos: su contador se pinta en rojo cuando tiene algo. */
  dlq: boolean;
  /** Nodo dibujado a mano como borrador de diseño: no existe en LocalStack. */
  draft?: boolean | undefined;
  /** Servicio propio con URL de salud en `pulse.config.json` (ADR 0013). */
  hasHealthUrl?: boolean | undefined;
};
export type ResourceNodeType = Node<ResourceNodeData, 'resource'>;

function ResourceNodeComponent({ id, data }: NodeProps<ResourceNodeType>) {
  // La selección vive en el almacén para que el lienzo, la tabla y el inspector coincidan.
  const selected = useFlowStore((s) => s.selectedNodeId === id);
  const stats = useNodeStats(id);
  const activity = useNodeActivity(id);
  const dimmed = useNodeDimmed(id);
  const health = useNodeService(id);
  const service = serviceState(id, data.hasHealthUrl === true, health);
  const status = service && serviceLabel(service, health?.code);
  // Que no responda se ve en los colores apagados. Transparente no: eso es «fuera del recorrido».
  const off = service === 'unreachable';
  const kind = KIND_STYLES[data.kind];
  const isDraft = data.draft === true;
  const count = isDraft ? 0 : stats.received || stats.sent;
  const isQueue = !isDraft && data.kind === 'queue';
  const dlqAlert = !isDraft && data.dlq && stats.queued > 0;

  // El paso actual late (si el sistema no pide menos movimiento); lo ya recorrido brilla en verde.
  const ring = isDraft
    ? 'border-dashed border-warn/70 bg-surface/85'
    : activity === 'error'
      ? 'border-err ring-4 ring-err/20'
      : activity === 'running'
        ? 'border-accent ring-4 ring-accent/25'
        : count > 0
          ? 'border-ok/70 ring-2 ring-ok/15'
          : 'border-line';

  return (
    <div
      className={`relative flex items-center gap-2.5 overflow-visible rounded-lg border bg-surface py-0 pr-2.5 pl-3.5 shadow-md shadow-black/40 transition-[border-color,opacity] duration-300 ${ring} ${dimmed ? 'opacity-45' : ''} ${selected ? 'outline-2 outline-offset-2 outline-soft' : ''}`}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
      // El nombre se corta para que todos los nodos midan lo mismo: completo al pasar el ratón.
      title={
        isDraft
          ? `${data.label} (borrador de diseño)`
          : [data.label, data.subtitle, status].filter(Boolean).join('\n')
      }
    >
      {isDraft && (
        <span className="pointer-events-none absolute -top-2.5 right-2 rounded-full border border-dashed border-warn/70 bg-canvas px-1.5 py-px font-mono text-[9px] font-semibold tracking-wide text-warn uppercase">
          Borrador
        </span>
      )}
      {activity === 'running' && (
        <span
          className="node-glow pointer-events-none absolute -inset-2 rounded-xl border-2 border-accent/60"
          aria-hidden="true"
        />
      )}
      {/* Franja del color del tipo: se reconoce la familia (cómputo, mensajería, datos) de lejos. */}
      <span
        className={`absolute inset-y-0 left-0 w-1 rounded-l-lg ${off ? 'bg-line' : ''}`}
        style={off ? undefined : { background: kind.fg }}
        aria-hidden="true"
      />
      <span
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-md ${off ? 'bg-canvas text-muted' : ''}`}
        style={off ? undefined : { background: kind.bg, color: kind.fg }}
        aria-hidden="true"
      >
        <KindIcon kind={data.kind} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        {/* Los identificadores (colas, tópicos…) en monoespaciada y un punto más pequeños, para
            que quepan igual que los nombres de servicio. */}
        <span
          className={`block truncate font-semibold ${off ? 'text-muted' : 'text-ink'} ${labelClass(data.kind) ? 'font-mono text-xs' : 'text-[13px]'}`}
        >
          {data.label}
        </span>
        <span className="flex text-[11px] text-muted">
          <span className="truncate">{data.subtitle ?? kind.name}</span>
          {/* Si va bien basta el punto verde. Lo demás se dice con palabras, y sin cortarse. */}
          {service && status && service !== 'up' && (
            <span className="shrink-0 whitespace-pre">
              {' · '}
              <span className={SERVICE_TEXT[service]}>{status.toLowerCase()}</span>
            </span>
          )}
        </span>
      </span>
      <Badge activity={activity} count={count} errors={stats.errors} />
      {service && (
        // Salud del servicio propio (ADR 0013). Cuando responde no hay texto a la vista: se deja
        // aquí para los lectores de pantalla.
        <span
          className={`absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full border-2 ring-2 ring-canvas ${SERVICE_DOT[service]}`}
          title={status}
        >
          {service === 'up' && <span className="sr-only">{status}</span>}
        </span>
      )}
      {isQueue && (
        <span
          className={`absolute -bottom-2.5 right-2 rounded-full border bg-canvas px-2 py-px font-mono text-[10px] ${dlqAlert ? 'border-err text-err' : 'border-line text-muted'}`}
        >
          {stats.queued} en cola
          {stats.inFlight > 0 && ` · ${stats.inFlight} en proceso`}
        </span>
      )}
      <Ports />
    </div>
  );
}

function Badge({
  activity,
  count,
  errors,
}: {
  activity: 'idle' | 'running' | 'error';
  count: number;
  errors: number;
}) {
  if (activity === 'running') {
    return (
      // Sin role="status": con 33 nodos, anunciar cada uno al activarse sería ruido. El paso
      // actual ya se anuncia en la tabla de ejecución.
      <span className="shrink-0">
        <span
          className="spinner block h-4 w-4 rounded-full border-2 border-accent/30 border-t-accent"
          aria-hidden="true"
        />
        <span className="sr-only">procesando</span>
      </span>
    );
  }
  // Éxitos y errores se muestran a la vez: un fallo no debe esconder lo que sí llegó, ni al revés.
  return (
    <span className="flex shrink-0 gap-1">
      {count > 0 && (
        <span className="rounded-full bg-ok/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ok">
          <span aria-hidden="true">✓ </span>
          <span className="sr-only">mensajes: </span>
          {count}
        </span>
      )}
      {errors > 0 && (
        <span className="rounded-full bg-err/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-err">
          <span aria-hidden="true">✕ </span>
          <span className="sr-only">errores: </span>
          {errors}
        </span>
      )}
    </span>
  );
}

export const ResourceNode = memo(ResourceNodeComponent);
