import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  Position,
  useViewportStore,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useCanvasLayoutStore } from '../../store/canvasLayout.js';
import { useEdgesDimmed, useEdgesFocused, useEdgesState, useFlowStore } from '../../store/flow.js';
import { edgeKey } from '../../store/trace.js';
import { along } from './canvasRoutes.js';
import { roundedPath, routeMidpoint, snapRoute, type Point, type Route } from './edgePath.js';
import type { EndOffsets } from './edgePorts.js';
import { LABEL_HEIGHT, type EventLabel } from './eventLabels.js';
import { ARROW_ID } from './EventLegend.js';
import { editableRoute, moveSegment, segmentHandles } from './editRoute.js';
import { simplify, type Side } from './router.js';

/** El lado de React Flow con el nombre que usa el trazador. */
const SIDE: Record<Position, Side> = {
  [Position.Left]: 'left',
  [Position.Right]: 'right',
  [Position.Top]: 'top',
  [Position.Bottom]: 'bottom',
};

/**
 * `route` es la ruta que calculó ELK; sin ella (o si el nodo se movió) se traza en escalera.
 * `jumps` son los cruces con otras conexiones, donde la línea dibuja un salto.
 */
export type FlowEdgeType = Edge<
  {
    route: Route | undefined;
    jumps: Point[];
    /** Viene de `pulse.config.json`, no de LocalStack: se pinta discontinua (ADR 0013). */
    configured: boolean;
    /** Conexión dibujada a mano como borrador de diseño: no existe en LocalStack. */
    draft?: boolean | undefined;
    /** La conexión elegida: enseña las asas para mover sus tramos (`editRoute.ts`). */
    editing: boolean;
    /** Dónde se guarda lo que se ajuste (`layoutSlot`). */
    slot: string;
    /**
     * Las conexiones reales que lleva (`edgeKey`), si junta varias o toca una caja plegada
     * (`collapse.ts`). Sin ellas, es la suya.
     */
    keys?: string[] | undefined;
    /** Cuántas conexiones reales junta: con más de una se dice en la línea. */
    count?: number | undefined;
    /**
     * Cuánto se apartan la salida y la llegada del centro de su lado, si comparten lado con otras
     * (`edgePorts.ts`). Sin esto, salen del centro, donde está el punto de React Flow.
     */
    ends?: EndOffsets | undefined;
    /**
     * En «Por eventos», si va por el bus o es una llamada directa: cambia el color y lleva punta de
     * flecha. En las demás formas no se distingue.
     */
    flow?: 'event' | 'direct' | undefined;
    /** Color en reposo, con el bus desplegado: el de su tópico o el de la cola. */
    tint?: string | undefined;
    /** La ruta ya está decidida: no se ajusta a los puntos de conexión (llega a una línea del bus). */
    exact?: boolean | undefined;
    /** Los eventos que se han visto pasar, en «Por eventos» (`eventLabels.ts`). */
    event?: EventLabel | undefined;
  },
  'flow'
>;

/** Radio del punto que marca la salida y la llegada, como el de React Flow (8 px con borde). */
const PORT_RADIUS = 4;

const STROKE: Record<string, string> = {
  idle: 'edge-idle',
  active: 'edge-active',
  'active-error': 'edge-active edge-error',
  done: 'edge-done',
  error: 'edge-failed',
};

function FlowEdgeComponent({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<FlowEdgeType>) {
  // La traza se indexa por origen y destino, no por el id de la conexión (puede ser un ARN).
  const own = edgeKey(source, target);
  const keys = useMemo(() => data?.keys ?? [own], [data?.keys, own]);
  const state = useEdgesState(keys);
  const dimmed = useEdgesDimmed(keys);
  const focused = useEdgesFocused(keys);
  const count = data?.count ?? 1;
  const elkRoute = data?.route;
  const exact = data?.exact === true;
  const jumps = data?.jumps;
  // Mientras se arrastra un asa, la ruta que se ve es la de la vista previa.
  const [preview, setPreview] = useState<Route | null>(null);
  const fromOffset = data?.ends?.from ?? 0;
  const toOffset = data?.ends?.to ?? 0;
  const snapped = useMemo(
    () =>
      exact
        ? (elkRoute ?? null)
        : elkRoute
          ? snapRoute(
              elkRoute,
              along({ x: sourceX, y: sourceY }, SIDE[sourcePosition], fromOffset),
              along({ x: targetX, y: targetY }, SIDE[targetPosition], toOffset),
            )
          : null,
    [
      exact,
      elkRoute,
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      fromOffset,
      toOffset,
    ],
  );
  const [path, labelX, labelY] = useMemo((): [string, number, number] => {
    const route = preview ?? snapped;
    if (route) {
      const middle = routeMidpoint(route);
      return [roundedPath(route, { jumps: jumps ?? [] }), middle.x, middle.y];
    }
    const [stepPath, x, y] = getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: 8,
    });
    return [stepPath, x, y];
  }, [preview, snapped, jumps, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition]);
  const active = state === 'active' || state === 'active-error';
  const editing = data?.editing ?? false;
  // Cada conexión marca su propia salida y su llegada: con varias por un lado, cada una tiene su
  // punto (`edgePorts.ts`) y el de React Flow, en el centro, ya no coincidiría. Como antes, solo en
  // los lados izquierdo y derecho.
  const drawn = preview ?? snapped;
  const start = drawn?.[0] ?? { x: sourceX, y: sourceY };
  const end = drawn?.at(-1) ?? { x: targetX, y: targetY };
  const sideways = (p: Position) => p === Position.Left || p === Position.Right;

  const isDraft = data?.draft === true;
  const portClass = `edge-port ${isDraft ? 'edge-port-draft' : ''} ${dimmed ? 'edge-port-dimmed' : focused ? 'edge-port-focused' : ''}`;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        {...(data?.tint ? { style: { '--edge-tint': data.tint } as CSSProperties } : {})}
        {...(data?.flow ? { markerEnd: `url(#${ARROW_ID})` } : {})}
        className={`${STROKE[state]} ${data?.tint ? 'edge-tinted' : data?.flow === 'event' ? 'edge-event' : ''} ${isDraft ? 'edge-draft' : ''} ${focused ? 'edge-focused' : ''} ${dimmed ? 'edge-dimmed' : ''} ${data?.configured ? 'edge-configured' : ''} ${editing ? 'edge-editing' : ''}`}
      />
      {sideways(sourcePosition) && !exact && (
        <circle className={portClass} cx={start.x} cy={start.y} r={PORT_RADIUS} />
      )}
      {sideways(targetPosition) && !data?.flow && (
        <circle className={portClass} cx={end.x} cy={end.y} r={PORT_RADIUS} />
      )}
      {active && <MovingMessage hopKeys={keys} path={path} labelX={labelX} labelY={labelY} />}
      {!active && data?.event && (
        <EdgeLabelRenderer>
          <div
            className={`edge-event-label ${dimmed ? 'opacity-20' : ''}`}
            style={{
              width: data.event.width,
              height: LABEL_HEIGHT,
              transform: `translate(-50%, -50%) translate(${data.event.x}px, ${data.event.y}px)`,
              ...(data.tint ? { color: data.tint } : {}),
            }}
            title={data.event.names.join('\n')}
          >
            {data.event.text}
          </div>
        </EdgeLabelRenderer>
      )}
      {!active && count > 1 && !data?.event && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded-full border border-line bg-canvas px-1.5 font-mono text-[10px] text-muted"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            title={`${count} conexiones juntas`}
          >
            ×{count}
          </div>
        </EdgeLabelRenderer>
      )}
      {editing && data && (
        <SegmentHandles
          edgeId={id}
          slot={data.slot}
          route={
            preview ??
            editableRoute(
              snapped ?? [
                { x: sourceX, y: sourceY },
                { x: targetX, y: targetY },
              ],
            )
          }
          onPreview={setPreview}
        />
      )}
    </>
  );
}

/** Lo que avanza un tramo con cada flecha del teclado (con Mayúsculas, de uno en uno). */
const KEY_STEP = 10;

/**
 * Las asas de la conexión elegida, una por tramo de en medio. Se arrastran con el ratón o se
 * mueven con las flechas; con doble clic o Supr la conexión vuelve a trazarse sola.
 */
function SegmentHandles({
  edgeId,
  slot,
  route,
  onPreview,
}: {
  edgeId: string;
  slot: string;
  route: Route;
  onPreview: (route: Route | null) => void;
}) {
  const zoom = useViewportStore((s) => s.transform[2]);
  const saveRoute = useCanvasLayoutStore((s) => s.saveRoute);
  const resetRoute = useCanvasLayoutStore((s) => s.resetRoute);
  const drag = useRef<{ index: number; axis: 'x' | 'y'; origin: number; base: Route } | null>(null);
  const handles = segmentHandles(route);
  const moved = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return null;
    const now = d.axis === 'x' ? e.clientX : e.clientY;
    return moveSegment(d.base, d.index, (now - d.origin) / zoom);
  };
  // Los extremos pegados a los puntos de conexión pueden traer medio píxel: se redondea.
  const save = (next: Route) =>
    saveRoute(
      slot,
      edgeId,
      simplify(next.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))),
    );

  return (
    <EdgeLabelRenderer>
      {handles.map((h, n) => (
        <button
          key={h.index}
          type="button"
          aria-label={`Tramo ${n + 1} de ${handles.length}: muévelo con las flechas; Supr vuelve al trazado automático`}
          title="Arrastra para mover el tramo · doble clic: trazado automático"
          className="nodrag nopan pointer-events-auto absolute size-3 rounded-sm border-2 border-accent bg-canvas shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          style={{
            transform: `translate(-50%, -50%) translate(${h.at.x}px, ${h.at.y}px)`,
            cursor: h.axis === 'x' ? 'ew-resize' : 'ns-resize',
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              index: h.index,
              axis: h.axis,
              origin: h.axis === 'x' ? e.clientX : e.clientY,
              base: route,
            };
          }}
          onPointerMove={(e) => {
            const next = moved(e);
            if (next) onPreview(next);
          }}
          onPointerUp={(e) => {
            const next = moved(e);
            drag.current = null;
            onPreview(null);
            if (next && next !== route) save(next);
          }}
          onPointerCancel={() => {
            drag.current = null;
            onPreview(null);
          }}
          onDoubleClick={() => resetRoute(slot, edgeId)}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === 'Delete' || e.key === 'Backspace') {
              e.preventDefault();
              resetRoute(slot, edgeId);
              return;
            }
            const step = e.shiftKey ? 1 : KEY_STEP;
            const keys: Record<string, number> =
              h.axis === 'x'
                ? { ArrowLeft: -step, ArrowRight: step }
                : { ArrowUp: -step, ArrowDown: step };
            const delta = keys[e.key];
            if (delta === undefined) return;
            e.preventDefault();
            e.stopPropagation();
            save(moveSegment(route, h.index, delta));
          }}
        />
      ))}
    </EdgeLabelRenderer>
  );
}

/** El mensaje que viaja por la conexión y la etiqueta con su evento. */
function MovingMessage({
  hopKeys,
  path,
  labelX,
  labelY,
}: {
  hopKeys: readonly string[];
  path: string;
  labelX: number;
  labelY: number;
}) {
  const label = useFlowStore((s) =>
    s.inFlight && hopKeys.includes(edgeKey(s.inFlight.from, s.inFlight.to))
      ? (s.inFlight.event ?? s.inFlight.transport)
      : null,
  );
  const seq = useFlowStore((s) => s.inFlightSeq);
  const durationMs = useFlowStore((s) => s.hopDurationMs);
  const failed = useFlowStore((s) => s.inFlight?.status !== 'ok');
  // En vivo, un salto que se deduce del grafo y no del mensaje (ADR 0010) se pinta hueco.
  const inferred = useFlowStore((s) => s.inFlight?.evidence === 'inferred');

  return (
    <>
      <Dot key={seq} path={path} durationMs={durationMs} failed={failed} inferred={inferred} />
      {label && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[11px] text-ink shadow"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {label}
            {inferred && <span className="text-muted"> · deducido</span>}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

/**
 * Punto animado con SVG `<animateMotion>`: lo mueve el navegador, sin un render por fotograma.
 * Se monta con `begin="indefinite"` y arranca antes de pintarse para no aparecer en el origen.
 */
function Dot({
  path,
  durationMs,
  failed,
  inferred,
}: {
  path: string;
  durationMs: number;
  failed: boolean;
  inferred: boolean;
}) {
  const motion = useRef<SVGAnimateMotionElement>(null);
  useLayoutEffect(() => {
    motion.current?.beginElement();
  }, []);
  return (
    <circle
      r={5}
      className={`flow-dot ${failed ? 'flow-dot-error' : ''} ${inferred ? 'flow-dot-inferred' : ''}`}
    >
      <animateMotion
        ref={motion}
        dur={`${durationMs}ms`}
        begin="indefinite"
        fill="freeze"
        path={path}
      />
    </circle>
  );
}

export const FlowEdge = memo(FlowEdgeComponent);
