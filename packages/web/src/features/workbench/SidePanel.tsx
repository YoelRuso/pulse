import type { Graph } from '@pulse/shared';
import { useEffectiveSideView, useWorkbenchStore, type SideView } from '../../store/workbench.js';
import { ResourceList } from '../resources/ResourceList.js';
import { PanelHeader } from './PanelHeader.js';
import { availableViews, type SourceViews } from './sourceViews.js';

const TITLES: Record<SideView, string> = {
  scenarios: 'Escenarios',
  executions: 'Ejecuciones',
  resources: 'Recursos',
  connection: 'Conexión',
};

/**
 * Panel izquierdo: la vista elegida en la barra de actividad. Los recursos salen del grafo; las
 * demás vistas las pone la fuente de datos, porque solo ella sabe qué ofrecer.
 */
export function SidePanel({ graph, sourceViews }: { graph: Graph; sourceViews: SourceViews }) {
  const view = useEffectiveSideView(availableViews(sourceViews));
  const setSideOpen = useWorkbenchStore((s) => s.setSideOpen);

  return (
    <section aria-label={TITLES[view]} className="flex h-full min-h-0 flex-col bg-panel">
      <PanelHeader
        title={TITLES[view]}
        side="left"
        shortcut="Ctrl+B"
        onCollapse={() => setSideOpen(false)}
      />
      {view === 'resources' ? (
        <ResourceList graph={graph} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">{sourceViews[view]}</div>
      )}
    </section>
  );
}
