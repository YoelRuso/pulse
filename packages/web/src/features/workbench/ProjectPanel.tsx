// Panel derecho: el proyecto observado. Hoy, el detalle del recurso; Archivos y Logs llegan en
// los próximos PR.
import type { Graph, GraphNode } from '@pulse/shared';
import type { ReactNode } from 'react';
import { useWorkbenchStore, type ProjectTab } from '../../store/workbench.js';
import { FilesTab } from '../files/FilesTab.js';
import { InspectorPanel } from '../inspector/InspectorPanel.js';
import { Tabs, type TabItem } from '../inspector/Tabs.js';
import { EmptyFeature } from './EmptyFeature.js';
import { LogsIcon } from './icons.js';
import { PanelHeader } from './PanelHeader.js';

const TABS: readonly TabItem<ProjectTab>[] = [
  { id: 'detail', label: 'Detalle' },
  { id: 'files', label: 'Archivos' },
  { id: 'logs', label: 'Logs' },
];

export function ProjectPanel({
  graph,
  collapsible,
  nodeActions,
}: {
  graph: Graph;
  collapsible: boolean;
  nodeActions?: ((node: GraphNode) => ReactNode) | undefined;
}) {
  const tab = useWorkbenchStore((s) => s.projectTab);
  const setTab = useWorkbenchStore((s) => s.setProjectTab);
  const setProjectOpen = useWorkbenchStore((s) => s.setProjectOpen);

  return (
    <aside aria-label="Panel del proyecto" className="flex h-full min-h-0 flex-col bg-panel">
      {collapsible && (
        <PanelHeader
          title="Proyecto"
          side="right"
          shortcut="Ctrl+Alt+B"
          onCollapse={() => setProjectOpen(false)}
        />
      )}
      <Tabs
        label="Panel del proyecto"
        items={TABS}
        active={tab}
        onChange={setTab}
        panelClassName="flex flex-col overflow-y-auto"
      >
        {tab === 'detail' && <InspectorPanel graph={graph} nodeActions={nodeActions} />}
        {tab === 'files' && <FilesTab />}
        {tab === 'logs' && (
          <EmptyFeature
            icon={<LogsIcon />}
            title="Logs"
            desktopText="Abre un proyecto para ver los logs de sus Lambdas, de los contenedores y de LocalStack."
          />
        )}
      </Tabs>
    </aside>
  );
}
