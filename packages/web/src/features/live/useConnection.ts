// La conexión con LocalStack en el front. El backend tiene la activa; el front recuerda la que
// eligió el usuario (localStorage) y, al entrar en vivo, se la vuelve a pedir al backend: así la
// app de escritorio, que arranca con la de por defecto, sigue mirando el LocalStack elegido.
import type { Connection } from '@pulse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkbenchStore } from '../../store/workbench.js';
import { connectionApi, sameConnection, type ApiResult } from './connectionClient.js';

/**
 * La conexión con la que se empieza: la guardada si el backend la acepta, si no la del backend.
 * `null` si no hay backend: el descubrimiento lo explicará.
 */
export async function syncConnection(
  saved: Connection | null,
  api: Pick<typeof connectionApi, 'get' | 'put'> = connectionApi,
): Promise<Connection | null> {
  const current = await api.get();
  if (!current.ok) return null;
  if (!saved || sameConnection(saved, current.value)) return current.value;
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
  const setSaved = useWorkbenchStore((s) => s.setSavedConnection);
  // La conexión que el front quiere, ya antes de que el backend conteste: así un evento del
  // LocalStack nuevo que llega mientras se cambia no se toma por un backend que la ha perdido.
  const wanted = useRef<Connection | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    busy.current = true;
    void syncConnection(useWorkbenchStore.getState().savedConnection).then((c) => {
      busy.current = false;
      if (cancelled) return;
      wanted.current = c;
      setConnection(c);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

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
    void connectionApi.put(target).finally(() => {
      busy.current = false;
    });
  }, []);

  return { loading, connection, apply, confirm };
}
