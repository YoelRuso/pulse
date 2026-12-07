// Fuente de datos «simulación»: reproduce los escenarios de un fixture sin LocalStack. Monta la
// mesa de trabajo con el grafo del fixture y le da lo que solo tiene sentido aquí: la lista de
// escenarios, la barra de reproducción y el registro de pasos. La mesa de trabajo y el lienzo no
// saben de dónde viene el grafo (ADR 0003).
import type { SimulationFixture } from '@pulse/shared';
import { AppHeader } from '../../app/AppHeader.js';
import { FlowCanvas } from '../canvas/FlowCanvas.js';
import { ExecutionLog } from '../execution/ExecutionLog.js';
import { CenterTabs } from '../workbench/CenterTabs.js';
import { Workbench } from '../workbench/Workbench.js';
import { PlaybackBar } from './PlaybackBar.js';
import { ScenarioList } from './ScenarioList.js';
import { StepSummary } from './StepSummary.js';
import { usePlayer } from './usePlayer.js';

export function SimulationView({ fixture }: { fixture: SimulationFixture }) {
  const { state, dispatch, scenario } = usePlayer(fixture);
  const { graph } = fixture;

  return (
    <>
      <AppHeader
        projectName={fixture.name}
        status={{ tone: 'warn', text: 'Recorrido simulado con datos de ejemplo' }}
      />
      <Workbench
        graph={graph}
        sourceViews={{
          scenarios: (
            <ScenarioList scenarios={fixture.scenarios} state={state} dispatch={dispatch} />
          ),
        }}
      >
        <CenterTabs>
          <PlaybackBar scenario={scenario} state={state} dispatch={dispatch} />
          <div className="h-[60vh] min-h-80 lg:h-auto lg:min-h-0 lg:flex-1">
            <FlowCanvas graph={graph} />
          </div>
          <ExecutionLog
            graph={graph}
            total={scenario.steps.length}
            correlationId={scenario.correlationId}
            summary={<StepSummary scenario={scenario} step={state.step} />}
            emptyText="Elige un flujo y pulsa «Ejecutar flujo»."
            onPickRow={(step) => dispatch({ type: 'seek', step })}
            announce={!state.playing}
          />
        </CenterTabs>
      </Workbench>
    </>
  );
}
