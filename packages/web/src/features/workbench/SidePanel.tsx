import type { Graph, Scenario } from '@pulse/shared';
import type { Dispatch } from 'react';
import { useWorkbenchStore } from '../../store/workbench.js';
import { ResourceList } from '../resources/ResourceList.js';
import type { PlayerAction, PlayerState } from '../simulation/player.js';
import { ScenarioList } from '../simulation/ScenarioList.js';
import { PanelHeader } from './PanelHeader.js';

const TITLES = { scenarios: 'Escenarios', resources: 'Recursos' } as const;

/** Panel izquierdo: la vista elegida en la barra de actividad. */
export function SidePanel({
  graph,
  scenarios,
  state,
  dispatch,
}: {
  graph: Graph;
  scenarios: readonly Scenario[];
  state: PlayerState;
  dispatch: Dispatch<PlayerAction>;
}) {
  const view = useWorkbenchStore((s) => s.sideView);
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
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ScenarioList scenarios={scenarios} state={state} dispatch={dispatch} />
        </div>
      ) : (
        <ResourceList graph={graph} />
      )}
    </section>
  );
}
