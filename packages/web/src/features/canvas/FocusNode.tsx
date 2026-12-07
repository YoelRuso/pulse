// Centra en el lienzo el nodo que se pide desde fuera (la lista de recursos). Va dentro de
// <ReactFlow> para poder usar su API sin un proveedor aparte.
import { useReactFlow } from '@xyflow/react';
import { useEffect } from 'react';
import { useWorkbenchStore } from '../../store/workbench.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

export function FocusNode() {
  const { getNode, getZoom, setCenter } = useReactFlow();
  const focusNodeId = useWorkbenchStore((s) => s.focusNodeId);
  const focusSeq = useWorkbenchStore((s) => s.focusSeq);

  useEffect(() => {
    if (!focusNodeId) return;
    const node = getNode(focusNodeId);
    if (!node) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    void setCenter(node.position.x + NODE_WIDTH / 2, node.position.y + NODE_HEIGHT / 2, {
      zoom: Math.max(getZoom(), 1),
      duration: reduceMotion ? 0 : 400,
    });
    // `focusSeq` repite el centrado aunque se pida el mismo nodo dos veces.
  }, [focusNodeId, focusSeq, getNode, getZoom, setCenter]);

  return null;
}
