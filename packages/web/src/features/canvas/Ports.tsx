// Puntos de conexión de un recurso o de una caja plegada: una entrada y una salida en cada lado.
// El lienzo elige por cuál va cada conexión (`pickSides`, en `canvasRoutes.ts`). No se pintan
// (siguen ahí: con `display: none` React Flow no podría medirlos): cada conexión dibuja su propio
// punto (`FlowEdge.tsx`), porque varias por un mismo lado no salen del centro (`edgePorts.ts`).
import { Handle, Position } from '@xyflow/react';
import { useDraftStore } from '../../store/draft.js';
import type { Side } from './router.js';

const POSITION: Record<Side, Position> = {
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
  top: Position.Top,
};
const SIDES = Object.keys(POSITION) as Side[];

/** Id del punto de conexión de un lado. */
export const handleId = (type: 'source' | 'target', side: Side) => `${type}-${side}`;

/** `connectable`: si en modo borrador se le pueden dibujar conexiones. */
export function Ports({ connectable = true }: { connectable?: boolean }) {
  const draftMode = useDraftStore((s) => s.draftMode) && connectable;
  return (
    <>
      {SIDES.flatMap((side) =>
        (['target', 'source'] as const).map((type) => (
          <Handle
            key={handleId(type, side)}
            id={handleId(type, side)}
            type={type}
            position={POSITION[side]}
            isConnectable={draftMode}
            className={`port ${draftMode ? 'port-connectable' : ''}`}
            style={draftMode ? undefined : { opacity: 0 }}
          />
        )),
      )}
    </>
  );
}
