// Leyenda de «Por eventos» (ADR 0019) y la punta de flecha que usan sus conexiones.
import { Panel } from '@xyflow/react';
import { QUEUE_COLOR, TOPIC_COLORS } from './busLayout.js';

/** Id de la punta de flecha, para `marker-end`. Toma el color de su línea. */
export const ARROW_ID = 'pulse-arrow';

export function ArrowMarker() {
  return (
    <svg width={0} height={0} className="absolute" aria-hidden="true">
      <defs>
        <marker
          id={ARROW_ID}
          viewBox="0 0 10 10"
          refX={9}
          refY={5}
          markerWidth={5}
          markerHeight={5}
          orient="auto"
        >
          {/* `context-stroke` no lo entienden todos los navegadores: el atributo es el repuesto. */}
          <path d="M0 0 L10 5 L0 10 Z" fill="#8b95a3" style={{ fill: 'context-stroke' }} />
        </marker>
      </defs>
    </svg>
  );
}

/** `open`: con el bus desplegado, cada evento lleva el color de su tópico. */
export function EventLegend({ open }: { open: boolean }) {
  return (
    // A la derecha de los controles del lienzo, que están en la misma esquina.
    <Panel position="bottom-left" style={{ marginLeft: 56 }}>
      <ul
        className="flex gap-5 rounded-lg border border-line bg-panel/90 px-3 py-1.5 text-xs text-muted"
        aria-label="Leyenda"
      >
        {open ? (
          <>
            <li className="flex items-center gap-2">
              <Line color={TOPIC_COLORS[0]!} />
              Evento, del color de su tópico
            </li>
            <li className="flex items-center gap-2">
              <Line color={QUEUE_COLOR} />
              De la cola a quien la lee
            </li>
          </>
        ) : (
          <li className="flex items-center gap-2">
            <Line color="var(--color-event)" dashed />
            Evento, por el bus
          </li>
        )}
        <li className="flex items-center gap-2">
          <Line color="#8b95a3" />
          Llamada directa
        </li>
      </ul>
    </Panel>
  );
}

function Line({ color, dashed = false }: { color: string; dashed?: boolean }) {
  return (
    <svg width={36} height={10} viewBox="0 0 36 10" aria-hidden="true">
      <path
        d="M0 5 H35"
        style={{ stroke: color }}
        fill="none"
        strokeWidth={2}
        strokeDasharray={dashed ? '6 4' : undefined}
        markerEnd={`url(#${ARROW_ID})`}
      />
    </svg>
  );
}
