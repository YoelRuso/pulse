import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import { memo, useLayoutEffect, useRef } from 'react';
import { useEdgeState, useFlowStore } from '../../store/flow.js';
import { edgeKey } from '../../store/trace.js';

export type FlowEdgeType = Edge<Record<string, never>, 'flow'>;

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
}: EdgeProps<FlowEdgeType>) {
  // La traza se indexa por origen y destino, no por el id de la conexión (puede ser un ARN).
  const key = edgeKey(source, target);
  const state = useEdgeState(key);
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const active = state === 'active' || state === 'active-error';

  return (
    <>
      <BaseEdge id={id} path={path} className={STROKE[state]} />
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

  return (
    <>
      <Dot key={seq} path={path} durationMs={durationMs} failed={failed} />
      {label && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan pointer-events-none absolute rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[11px] text-ink shadow"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {label}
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
function Dot({ path, durationMs, failed }: { path: string; durationMs: number; failed: boolean }) {
  const motion = useRef<SVGAnimateMotionElement>(null);
  useLayoutEffect(() => {
    motion.current?.beginElement();
  }, []);
  return (
    <circle r={5} className={`flow-dot ${failed ? 'flow-dot-error' : ''}`}>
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
