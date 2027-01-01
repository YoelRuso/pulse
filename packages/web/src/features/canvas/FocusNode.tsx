// Centra en el lienzo el nodo que se pide desde fuera (la lista de recursos). Va dentro de
// <ReactFlow> para poder usar su API sin un proveedor aparte.
import { useReactFlow } from '@xyflow/react';
import { useEffect, useRef } from 'react';
import { useWorkbenchStore } from '../../store/workbench.js';
import type { BusNodeType } from './BusNode.js';
import { BUS_ID } from './eventMap.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

/** @param hidden no se ve el lienzo: se centra al volver, porque con tamaño cero saldría `NaN`. */
export function FocusNode({ hidden }: { hidden: boolean }) {
  const { getNode, getZoom, setCenter } = useReactFlow();
  const focusNodeId = useWorkbenchStore((s) => s.focusNodeId);
  const focusSeq = useWorkbenchStore((s) => s.focusSeq);
  /** La última petición atendida: volver a ver el lienzo no la repite. */
  const handled = useRef(0);

  useEffect(() => {
    if (!focusNodeId || hidden || handled.current === focusSeq) return;
    handled.current = focusSeq;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const node = getNode(focusNodeId);
    if (!node) {
      // En «Por eventos», un tópico o una cola están dentro del bus: se centra el bus.
      // Desplegado es otro nodo (`busframe`) y sus recursos ya están en el lienzo.
      const found = getNode(BUS_ID);
      if (found?.type !== 'bus') return;
      const bus = found as BusNodeType;
      if (!bus.data.members.includes(focusNodeId)) return;
      const { width, height } = bus.data;
      void setCenter(bus.position.x + width / 2, bus.position.y + height / 2, {
        zoom: getZoom(),
        duration: reduceMotion ? 0 : 400,
      });
      return;
    }
    void setCenter(
      node.position.x + (node.width ?? NODE_WIDTH) / 2,
      node.position.y + (node.height ?? NODE_HEIGHT) / 2,
      {
        zoom: Math.max(getZoom(), 1),
        duration: reduceMotion ? 0 : 400,
      },
    );
    // `focusSeq` repite el centrado aunque se pida el mismo nodo dos veces.
  }, [focusNodeId, focusSeq, hidden, getNode, getZoom, setCenter]);

  return null;
}
