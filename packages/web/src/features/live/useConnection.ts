// La conexión con LocalStack en el front. El backend tiene la activa; el front recuerda la que
// eligió el usuario (localStorage) y, al entrar en vivo, se la vuelve a pedir al backend: así la
// app de escritorio, que arranca con la de por defecto, sigue mirando el LocalStack elegido.
// Si el proyecto abierto pide la suya en `pulse.config.json`, manda esa (ADR 0013).
import type { Connection, ProjectSummary } from '@pulse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useProjectStore } from '../../store/project.js';
import { useWorkbenchStore } from '../../store/workbench.js';
import { connectionApi, sameConnection, type ApiResult } from './connectionClient.js';

/**
 * La conexión con la que se empieza: la guardada si el backend la acepta, si no la del backend.
 * Si el proyecto pide una (`asked`), el backend ya la tiene puesta y no se pisa con la guardada.
 * `null` si no hay backend: el descubrimiento lo explicará.
 */
export async function syncConnection(
  saved: Connection | null,
  api: Pick<typeof connectionApi, 'get' | 'put'> = connectionApi,
  asked?: Connection,
): Promise<Connection | null> {
  const current = await api.get();
  if (!current.ok) return null;
  if (asked || !saved || sameConnection(saved, current.value)) return current.value;
  const applied = await api.put(saved);
  return applied.ok ? applied.value : current.value;
}

/**
 * Si hay que volver a pedirle al backend la conexión elegida. Pasa cuando el backend se reinicia:
 * arranca con la de por defecto, y el canal en vivo, que se reabre solo, lo cuenta en su evento
 * `health`. No se pide mientras ya hay un cambio en curso.
 */
export function needsResync(
  reportedEndpoint: string,
  wanted: Connection | null,
  busy: boolean,
): wanted is Connection {
  return !busy && wanted !== null && reportedEndpoint !== wanted.endpoint;
}

export interface ConnectionState {
  /** Aún se está sincronizando con el backend. */
  loading: boolean;
  connection: Connection | null;
  /** El proyecto observado, si el backend lo dice (ADR 0013). */
  project: ProjectSummary | null;
  /** Cambia la conexión del backend y la recuerda. */
  apply: (connection: Connection) => Promise<ApiResult<Connection>>;
  /**
   * El backend dice que mira `endpoint` (evento `health`). Si no es la conexión elegida, se la
   * vuelve a pedir.
   */
  confirm: (endpoint: string) => void;
}

export function useConnection(): ConnectionState {
  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const setSaved = useWorkbenchStore((s) => s.setSavedConnection);
  // Abrir otro proyecto o recargarlo en el escritorio puede cambiar la conexión del backend.
  const projectName = useProjectStore((s) => s.name);
  const projectRevision = useProjectStore((s) => s.revision);
  // La conexión que el front quiere, ya antes de que el backend conteste: así un evento del
  // LocalStack nuevo que llega mientras se cambia no se toma por un backend que la ha perdido.
  const wanted = useRef<Connection | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    busy.current = true;
    void (async () => {
      const summary = await connectionApi.project();
      const asked = summary.ok ? summary.value.connection : undefined;
      const c = await syncConnection(
        useWorkbenchStore.getState().savedConnection,
        connectionApi,
        asked,
      );
      busy.current = false;
      if (cancelled) return;
      wanted.current = c;
      setConnection(c);
      setProject(summary.ok ? summary.value : null);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [projectName, projectRevision]);

  const apply = useCallback(
    async (next: Connection) => {
      const previous = wanted.current;
      wanted.current = next;
      busy.current = true;
      const result = await connectionApi.put(next);
      busy.current = false;
      if (result.ok) {
        wanted.current = result.value;
        setConnection(result.value);
        setSaved(result.value);
      } else {
        wanted.current = previous;
      }
      return result;
    },
    [setSaved],
  );

  const confirm = useCallback((endpoint: string) => {
    const target = wanted.current;
    if (!needsResync(endpoint, target, busy.current)) return;
    busy.current = true;
    void (async () => {
      // El backend ha pasado a la del proyecto (se ha abierto otro o ha arrancado con él): se
      // adopta, en vez de devolverlo a la de antes.
      const summary = await connectionApi.project();
      const asked = summary.ok ? summary.value.connection : undefined;
      if (summary.ok && asked?.endpoint === endpoint) {
        wanted.current = asked;
        setConnection(asked);
        setProject(summary.value);
        return;
      }
      await connectionApi.put(target);
    })().finally(() => {
      busy.current = false;
    });
  }, []);

  return { loading, connection, project, apply, confirm };
}
