import type { Graph } from '@pulse/shared';
import type { ReactNode } from 'react';
import { useEffectiveSideView, useWorkbenchStore } from '../../store/workbench.js';
import { ResourceList } from '../resources/ResourceList.js';
import { PanelHeader } from './PanelHeader.js';

const TITLES = { scenarios: 'Escenarios', resources: 'Recursos' } as const;

/**
 * Panel izquierdo: la vista elegida en la barra de actividad. Los recursos salen del grafo; la
 * vista de escenarios la pone la fuente de datos, porque solo ella sabe qué se puede ejecutar.
 */
export function SidePanel({ graph, scenarioView }: { graph: Graph; scenarioView?: ReactNode }) {
  const view = useEffectiveSideView(scenarioView !== undefined);
  const setSideOpen = useWorkbenchStore((s) => s.setSideOpen);

  return (
    <section aria-label={TITLES[view]} className="flex h-full min-h-0 flex-col bg-panel">
      <PanelHeader
        title={TITLES[view]}
        side="left"
        shortcut="Ctrl+B"
        onCollapse={() => setSideOpen(false)}
      />
      {view === 'scenarios' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">{scenarioView}</div>
      ) : (
        <ResourceList graph={graph} />
      )}
    </section>
  );
}
