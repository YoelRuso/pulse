// Panel derecho: el proyecto observado. Hoy, el detalle del recurso; Archivos y Logs llegan en
// los próximos PR.
import type { Graph } from '@pulse/shared';
import { useWorkbenchStore, type ProjectTab } from '../../store/workbench.js';
import { InspectorPanel } from '../inspector/InspectorPanel.js';
import { Tabs, type TabItem } from '../inspector/Tabs.js';
import { EmptyFeature } from './EmptyFeature.js';
import { FilesIcon, LogsIcon } from './icons.js';
import { PanelHeader } from './PanelHeader.js';

const TABS: readonly TabItem<ProjectTab>[] = [
  { id: 'detail', label: 'Detalle' },
  { id: 'files', label: 'Archivos' },
  { id: 'logs', label: 'Logs' },
];

export function ProjectPanel({ graph, collapsible }: { graph: Graph; collapsible: boolean }) {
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
        {tab === 'detail' && <InspectorPanel graph={graph} />}
        {tab === 'files' && (
          <EmptyFeature
            icon={<FilesIcon />}
            title="Archivos del proyecto"
            desktopText="Abre la carpeta de un proyecto para ver sus archivos, solo en lectura."
          />
        )}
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
