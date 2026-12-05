import { AppHeader } from './app/AppHeader.js';
import { FlowCanvas } from './features/canvas/FlowCanvas.js';
import { ExecutionLog } from './features/execution/ExecutionLog.js';
import { urbanMove } from './features/simulation/fixture.js';
import { PlaybackBar } from './features/simulation/PlaybackBar.js';
import { StepSummary } from './features/simulation/StepSummary.js';
import { usePlayer } from './features/simulation/usePlayer.js';
import { CenterTabs } from './features/workbench/CenterTabs.js';
import { Workbench } from './features/workbench/Workbench.js';

export function App() {
  const { state, dispatch, scenario } = usePlayer(urbanMove);

  return (
    // En pantalla ancha todo cabe en la ventana; en estrecha la página hace scroll y el lienzo
    // tiene una altura fija para que siga siendo usable.
    <div className="flex min-h-dvh flex-col bg-canvas text-sm text-ink lg:h-dvh">
      <AppHeader projectName={urbanMove.name} />
      <Workbench
        graph={urbanMove.graph}
        scenarios={urbanMove.scenarios}
        state={state}
        dispatch={dispatch}
      >
        <CenterTabs>
          <PlaybackBar scenario={scenario} state={state} dispatch={dispatch} />
          <div className="h-[60vh] min-h-80 lg:h-auto lg:min-h-0 lg:flex-1">
            <FlowCanvas graph={urbanMove.graph} />
          </div>
          <ExecutionLog
            graph={urbanMove.graph}
            total={scenario.steps.length}
            correlationId={scenario.correlationId}
            summary={<StepSummary scenario={scenario} step={state.step} />}
            emptyText="Elige un flujo y pulsa «Ejecutar flujo»."
            onPickRow={(step) => dispatch({ type: 'seek', step })}
            announce={!state.playing}
          />
        </CenterTabs>
      </Workbench>
    </div>
  );
}
