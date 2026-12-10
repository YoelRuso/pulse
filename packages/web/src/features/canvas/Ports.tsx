// Puntos de conexión de un recurso o de una caja plegada: una entrada y una salida en cada lado.
// El lienzo elige por cuál va cada conexión (`pickSides`, en `canvasRoutes.ts`). No se pintan
// (siguen ahí: con `display: none` React Flow no podría medirlos): cada conexión dibuja su propio
// punto (`FlowEdge.tsx`), porque varias por un mismo lado no salen del centro (`edgePorts.ts`).
import { Handle, Position } from '@xyflow/react';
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

export function Ports() {
  return (
    <>
      {SIDES.flatMap((side) =>
        (['target', 'source'] as const).map((type) => (
          <Handle
            key={handleId(type, side)}
            id={handleId(type, side)}
            type={type}
            position={POSITION[side]}
            isConnectable={false}
            className="port"
            style={{ opacity: 0 }}
          />
        )),
      )}
    </>
  );
}
