import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { useEdgeDimmed, useEdgeState, useFlowStore } from '../../store/flow.js';
import { edgeKey } from '../../store/trace.js';
import { roundedPath, routeMidpoint, snapRoute, type Point, type Route } from './edgePath.js';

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
  },
  'flow'
>;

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
  const key = edgeKey(source, target);
  const state = useEdgeState(key);
  const dimmed = useEdgeDimmed(key);
  const elkRoute = data?.route;
  const jumps = data?.jumps;
  const [path, labelX, labelY] = useMemo((): [string, number, number] => {
    const route =
      elkRoute && snapRoute(elkRoute, { x: sourceX, y: sourceY }, { x: targetX, y: targetY });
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
  }, [elkRoute, jumps, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition]);
  const active = state === 'active' || state === 'active-error';

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className={`${STROKE[state]} ${dimmed ? 'edge-dimmed' : ''} ${data?.configured ? 'edge-configured' : ''}`}
      />
      {active && <MovingMessage hopKey={key} path={path} labelX={labelX} labelY={labelY} />}
    </>
  );
}

/** El mensaje que viaja por la conexión y la etiqueta con su evento. */
function MovingMessage({
  hopKey,
  path,
  labelX,
  labelY,
}: {
  hopKey: string;
  path: string;
  labelX: number;
  labelY: number;
}) {
  const label = useFlowStore((s) =>
    s.inFlight && edgeKey(s.inFlight.from, s.inFlight.to) === hopKey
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
