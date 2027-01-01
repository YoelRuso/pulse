// Fuente de datos «en vivo»: la arquitectura que el backend descubre en LocalStack (ADR 0006). La
// mesa de trabajo y el lienzo son los mismos que en la simulación. En vez de recorridos de ejemplo, las
// ejecuciones que se observan en LocalStack (ADR 0010), que se animan al llegar, y los escenarios
// guardados del proyecto, que lanzan acciones de verdad (ADR 0020).
import type { Connection, DiscoveryIssue, Graph, LiveEvent } from '@pulse/shared';
import { useCallback, useEffect } from 'react';
import { AppHeader } from '../../app/AppHeader.js';
import { useFlowStore } from '../../store/flow.js';
import { FlowCanvas } from '../canvas/FlowCanvas.js';
import { ExecutionLog } from '../execution/ExecutionLog.js';
import { PlaybackBar } from '../playback/PlaybackBar.js';
import { CenterTabs } from '../workbench/CenterTabs.js';
import { Workbench } from '../workbench/Workbench.js';
import { sameConnection } from './connectionClient.js';
import { ConnectionPanel } from './ConnectionPanel.js';
import { ExecutionList } from './ExecutionList.js';
import { headerStatus } from './headerStatus.js';
import { issuesTitle } from './issues.js';
import type { TopologyState } from './topologyState.js';
import { useConnection } from './useConnection.js';
import { useLiveEvents } from './useLiveEvents.js';
import { useLivePlayback } from './useLivePlayback.js';
import { useOwnScenarios } from './useOwnScenarios.js';
import { useSpies } from './useSpies.js';
import { NodeMessages } from './NodeMessages.js';
import { ResourceActions } from './ResourceActions.js';
import { SavedScenarioList } from './SavedScenarioList.js';
import { useScenarioRun } from './useScenarioRun.js';
import { useTopology } from './useTopology.js';

const EMPTY_GRAPH: Graph = { nodes: [], edges: [] };

const secondary =
  'min-h-9 rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink transition-colors hover:border-soft/50 disabled:cursor-not-allowed disabled:opacity-50';

const time = (iso: string) => new Date(iso).toLocaleTimeString('es-ES');

/** Identifica la conexión para volver a descubrir al cambiarla; `null` mientras se sincroniza. */
function connectionKey(loading: boolean, connection: Connection | null): string | null {
  if (loading) return null;
  return connection ? `${connection.endpoint}|${connection.region}` : 'sin-backend';
}

export function LiveView() {
  const { loading: syncing, connection, project, apply, confirm } = useConnection();
  const key = connectionKey(syncing, connection);
  const state = useTopology(key);
  const { topology, loading, refresh, receive } = state;
  const spies = useSpies(key === 'sin-backend' ? null : key);
  const playback = useLivePlayback();
  const receiveExecution = playback.receive;
  const scenarios = useScenarioRun(connection, project);
  const stopScenario = scenarios.stop;
  const own = useOwnScenarios();

  // Lo que cambia mientras se mira (ADR 0008): contadores de las colas, recursos nuevos o
  // borrados, y si LocalStack deja de responder o vuelve.
  const onLiveEvent = useCallback(
    (event: LiveEvent) => {
      if (event.type === 'stats') useFlowStore.getState().setLiveStats(event.queues);
      else if (event.type === 'topology') receive({ kind: 'ok', topology: event.topology });
      else if (event.type === 'trace') receiveExecution(event.execution);
      else if (event.type === 'services') useFlowStore.getState().setServices(event.services);
      else {
        // Un backend que se ha reiniciado mira el LocalStack por defecto: se le vuelve a pedir el
        // elegido. Al cambiarlo, el backend lo reparte todo de nuevo por este mismo canal.
        confirm(event.endpoint);
        if (!event.reachable) {
          receive({
            kind: 'unreachable',
            message: `No se puede conectar con LocalStack en ${event.endpoint}`,
          });
        }
      }
    },
    [confirm, receive, receiveExecution],
  );
  // Sin backend (la demo publicada) no hay canal que abrir.
  const channel = useLiveEvents(key === 'sin-backend' ? null : key, onLiveEvent);

  // Cambiar a otro LocalStack vuelve a descubrir solo (cambia la clave). Confirmar el mismo
  // también: quien pulsa «Conectar» espera ver el estado de ahora.
  const onApply = useCallback(
    async (next: Connection) => {
      // Antes de cambiar: el paso siguiente iría al LocalStack nuevo.
      stopScenario();
      const result = await apply(next);
      if (result.ok && connection && sameConnection(connection, result.value)) refresh();
      return result;
    },
    [apply, connection, refresh, stopScenario],
  );
  // Dos LocalStack pueden tener tópicos con el mismo ARN: los eventos de uno no son del otro.
  useEffect(() => useFlowStore.getState().forgetEvents(), [key]);

  const graph = topology?.graph ?? EMPTY_GRAPH;
  const labelOf = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;
  const current = playback.executions.find((e) => e.id === playback.currentId);

  // Lo que dejó la simulación (traza y recurso elegido) no existe aquí. Al salir se suelta la
  // selección; la traza la vuelve a escribir el reproductor al montar.
  useEffect(() => {
    const flow = useFlowStore.getState();
    flow.clear();
    flow.selectNode(null);
    return () => {
      // Los contadores de LocalStack no tienen sentido en la simulación.
      const flow = useFlowStore.getState();
      flow.clear();
      flow.selectNode(null);
    };
  }, []);

  return (
    <>
      <AppHeader
        projectName={project?.name ?? 'LocalStack'}
        status={headerStatus(state, connection, channel)}
      />
      <Workbench
        graph={graph}
        nodeActions={(node) => (
          <>
            <NodeMessages node={node} executions={playback.executions} labelOf={labelOf} />
            <ResourceActions node={node} nodes={graph.nodes} own={own} locked={scenarios.busy} />
          </>
        )}
        sourceViews={{
          // Sin escenarios no hay vista: el panel enseña los recursos.
          ...(project?.scenarios?.length || own?.list.length || own?.error
            ? {
                scenarios: (
                  <SavedScenarioList
                    scenarios={project?.scenarios ?? []}
                    own={own}
                    nodes={graph.nodes}
                    run={scenarios.run}
                    busy={scenarios.busy}
                    onLaunch={scenarios.launch}
                    onStop={scenarios.stop}
                  />
                ),
              }
            : {}),
          executions: (
            <ExecutionList
              executions={playback.executions}
              labelOf={labelOf}
              selectedId={playback.currentId}
              follow={playback.follow}
              onSelect={playback.select}
              onFollowChange={playback.setFollow}
              spies={{
                status: spies.status,
                busy: spies.busy,
                error: spies.error,
                onChange: (enabled) => void spies.setEnabled(enabled),
              }}
            />
          ),
          // El formulario empieza con la conexión del backend: se rehace una sola vez, cuando
          // llega. Después conserva lo escrito y el mensaje de «Conectar».
          connection: (
            <ConnectionPanel
              key={syncing ? 'sync' : 'ready'}
              connection={connection}
              project={project}
              onApply={onApply}
            />
          ),
        }}
      >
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
              aria-pressed={playback.follow}
              onClick={() => {
                const next = !playback.follow;
                playback.setFollow(next);
                if (!next && current) playback.dismiss();
              }}
              title={
                playback.follow
                  ? 'Pausar el seguimiento automático para explorar el grafo sin interrupciones'
                  : 'Reanudar el seguimiento automático de ejecuciones en directo'
              }
              className={`flex items-center gap-2 ${secondary} ${playback.follow ? 'border-ok/50 text-ink' : 'text-muted'}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${playback.follow ? 'bg-ok' : 'bg-muted/50'}`}
                aria-hidden="true"
              />
              {playback.follow ? 'Seguir en directo' : 'Directo en pausa'}
            </button>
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
            {graph.nodes.length > 0 ? (
              <FlowCanvas
                graph={graph}
                // Cada proyecto recuerda su disposición. No va el endpoint: puede llegar después
                // del grafo y la clave cambiaría a mitad.
                layoutKey={`en-vivo:${project?.name ?? 'sin-proyecto'}`}
                onDismiss={playback.dismiss}
                {...(current
                  ? {
                      dock: (
                        <PlaybackBar
                          title="Recorrido de"
                          correlationId={current.correlationId ?? 'sin identificador'}
                          steps={current.hops}
                          state={playback.state}
                          dispatch={playback.dispatch}
                          labelOf={labelOf}
                          playLabel="Reproducir"
                          {...(playback.follow
                            ? {
                                onPauseFollow: () => {
                                  playback.setFollow(false);
                                  playback.dismiss();
                                },
                              }
                            : {})}
                          onDismiss={playback.dismiss}
                        />
                      ),
                    }
                  : {})}
              />
            ) : (
              <LiveMessage state={state} />
            )}
          </div>
          {graph.nodes.length > 0 && (
            <ExecutionLog
              graph={graph}
              {...(current?.correlationId ? { correlationId: current.correlationId } : {})}
              {...(current
                ? {
                    onPickRow: (step) => playback.dispatch({ type: 'seek', step }),
                    announce: !playback.state.playing,
                  }
                : {})}
              emptyText={
                playback.executions.length > 0
                  ? 'Elige una ejecución en «Ejecuciones» para verla en el lienzo.'
                  : 'Aún no se ha visto pasar ningún mensaje. Envía uno desde el detalle de un recurso o con «pnpm demo:order».'
              }
            />
          )}
        </CenterTabs>
      </Workbench>
    </>
  );
}

function IssuesBanner({ issues }: { issues: readonly DiscoveryIssue[] }) {
  return (
    <div role="alert" className="border-b border-warn/40 bg-warn/10 px-4 py-2 text-[13px]">
      <p className="font-semibold text-warn">{issuesTitle(issues)}</p>
      <ul className="mt-1 text-xs text-soft">
        {issues.map((i, index) => (
          // Un mismo origen puede avisar varias veces (cada conexión de pulse.config.json).
          <li key={`${i.service}-${index}`}>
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
    text = `${error.message}. Comprueba que está en marcha, o elige otro en el panel Conexión.`;
  } else if (error) {
    title = 'Sin conexión con el backend';
    text = `${error.message} El modo En vivo lo necesita: arranca Pulse con «pnpm dev» o usa la app de escritorio.`;
  } else if (topology) {
    title = 'No hay recursos que mostrar';
    text =
      'LocalStack responde, pero no tiene recursos que Pulse sepa descubrir: tópicos SNS, colas SQS, funciones Lambda, buckets S3, reglas de EventBridge ni programaciones de Scheduler.';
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
