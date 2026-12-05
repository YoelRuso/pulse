import { useEffect } from 'react';
import { useFlowStore } from '../../store/flow.js';
import { useWorkbenchStore } from '../../store/workbench.js';

/**
 * Atajos de la mesa de trabajo, los mismos que en VS Code: Ctrl+B pliega o muestra el panel
 * izquierdo y Ctrl+Alt+B el derecho. Además, elegir un recurso (en el lienzo o en la tabla)
 * muestra su detalle aunque el panel estuviera plegado.
 */
export function useWorkbenchShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.code !== 'KeyB') return;
      event.preventDefault();
      const s = useWorkbenchStore.getState();
      if (event.altKey) s.setProjectOpen(!s.projectOpen);
      else s.setSideOpen(!s.sideOpen);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(
    () =>
      useFlowStore.subscribe((s, prev) => {
        if (s.selectedNodeId && s.selectedNodeId !== prev.selectedNodeId) {
          useWorkbenchStore.getState().showDetail();
        }
      }),
    [],
  );
}
