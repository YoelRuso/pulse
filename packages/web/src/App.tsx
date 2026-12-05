import { AppHeader } from './app/AppHeader.js';
import { FlowCanvas } from './features/canvas/FlowCanvas.js';
import { urbanMove } from './features/simulation/fixture.js';
import { ScenarioBar } from './features/simulation/ScenarioBar.js';
import { StepStatus } from './features/simulation/StepStatus.js';
import { usePlayer } from './features/simulation/usePlayer.js';

export function App() {
  const { state, dispatch, scenario } = usePlayer(urbanMove.scenarios);

  return (
    <div className="flex h-dvh flex-col bg-canvas text-sm text-ink">
      <AppHeader projectName={urbanMove.name} />
      <ScenarioBar scenarios={urbanMove.scenarios} state={state} dispatch={dispatch} />
      <main className="min-h-0 flex-1">
        <FlowCanvas graph={urbanMove.graph} />
      </main>
      <StepStatus scenario={scenario} state={state} />
    </div>
  );
}
