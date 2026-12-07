// Fuente de datos «en vivo»: la arquitectura que el backend descubre en LocalStack (ADR 0006). La
// mesa de trabajo y el lienzo son los mismos que en la simulación; aquí no hay escenarios ni
// registro de pasos: seguir cada mensaje llega en el Nivel 4.
import type { DiscoveryIssue, Graph } from '@pulse/shared';
import { useEffect } from 'react';
import { AppHeader, type HeaderStatus } from '../../app/AppHeader.js';
import { useFlowStore } from '../../store/flow.js';
import { FlowCanvas } from '../canvas/FlowCanvas.js';
import { CenterTabs } from '../workbench/CenterTabs.js';
import { Workbench } from '../workbench/Workbench.js';
import type { TopologyState } from './topologyState.js';
import { useTopology } from './useTopology.js';

const EMPTY_GRAPH: Graph = { nodes: [], edges: [] };

const secondary =
  'min-h-9 rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink transition-colors hover:border-soft/50 disabled:cursor-not-allowed disabled:opacity-50';

const time = (iso: string) => new Date(iso).toLocaleTimeString('es-ES');

function headerStatus({ topology, loading, error }: TopologyState): HeaderStatus {
  if (error?.kind === 'unreachable') return { tone: 'err', text: 'LocalStack no responde' };
  if (error) return { tone: 'err', text: 'Sin conexión con el backend' };
  if (topology) return { tone: 'ok', text: 'Arquitectura descubierta en LocalStack' };
  return { tone: 'muted', text: loading ? 'Descubriendo…' : 'Sin datos' };
}

export function LiveView() {
  const state = useTopology();
  const { topology, loading, refresh } = state;
  const graph = topology?.graph ?? EMPTY_GRAPH;

  // Lo que dejó la simulación (traza y recurso elegido) no existe aquí. Al salir se suelta la
  // selección; la traza la vuelve a escribir el reproductor al montar.
  useEffect(() => {
    const flow = useFlowStore.getState();
    flow.clear();
    flow.selectNode(null);
    return () => useFlowStore.getState().selectNode(null);
  }, []);

  return (
    <>
      <AppHeader projectName="LocalStack" status={headerStatus(state)} />
      <Workbench graph={graph}>
        <CenterTabs>
          <div
            role="group"
            aria-label="Descubrimiento"
            className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-4 py-2"
          >
            <p className="mr-auto min-w-0 truncate text-[13px] text-muted">
              {topology ? (
                <>
                  {graph.nodes.length} recursos · {graph.edges.length} conexiones · descubierto a
                  las <span className="font-mono">{time(topology.discoveredAt)}</span>
                </>
              ) : (
                'Arquitectura de LocalStack'
              )}
            </p>
            <button
              type="button"
              className={secondary}
              onClick={refresh}
              disabled={loading}
              aria-busy={loading}
            >
              {loading ? 'Descubriendo…' : 'Volver a descubrir'}
            </button>
          </div>
          {topology && topology.issues.length > 0 && <IssuesBanner issues={topology.issues} />}
          <div className="h-[60vh] min-h-80 lg:h-auto lg:min-h-0 lg:flex-1">
            {graph.nodes.length > 0 ? <FlowCanvas graph={graph} /> : <LiveMessage state={state} />}
          </div>
        </CenterTabs>
      </Workbench>
    </>
  );
}

function IssuesBanner({ issues }: { issues: readonly DiscoveryIssue[] }) {
  return (
    <div role="alert" className="border-b border-warn/40 bg-warn/10 px-4 py-2 text-[13px]">
      <p className="font-semibold text-warn">
        El grafo está incompleto: no se pudo descubrir {issues.map((i) => i.service).join(', ')}.
      </p>
      <ul className="mt-1 text-xs text-soft">
        {issues.map((i) => (
          <li key={i.service}>
            <span className="font-semibold">{i.service}:</span> {i.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Lo que se ve en lugar del lienzo cuando no hay nada que pintar. */
function LiveMessage({ state }: { state: TopologyState }) {
  const { topology, loading, error } = state;
  let title: string;
  let text: string;
  if (error?.kind === 'unreachable') {
    title = 'LocalStack no responde';
    text = `${error.message}. Comprueba que está en marcha y vuelve a descubrir.`;
  } else if (error) {
    title = 'Sin conexión con el backend';
    text = `${error.message} El modo En vivo lo necesita: arranca Pulse con «pnpm dev» o usa la app de escritorio.`;
  } else if (topology) {
    title = 'No hay recursos que mostrar';
    text = 'LocalStack responde, pero no tiene tópicos SNS, colas SQS ni funciones Lambda.';
  } else {
    title = loading ? 'Descubriendo la arquitectura…' : 'Sin datos';
    text = 'Pulse está preguntando a LocalStack qué recursos existen.';
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
      <p className="max-w-md text-[13px] text-muted">{text}</p>
    </div>
  );
}
