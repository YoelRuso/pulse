// La conexión con LocalStack en el front. El backend tiene la activa; el front recuerda la que
// eligió el usuario (localStorage) y, al entrar en vivo, se la vuelve a pedir al backend: así la
// app de escritorio, que arranca con la de por defecto, sigue mirando el LocalStack elegido.
import type { Connection } from '@pulse/shared';
import { useCallback, useEffect, useState } from 'react';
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

export interface ConnectionState {
  /** Aún se está sincronizando con el backend. */
  loading: boolean;
  connection: Connection | null;
  /** Cambia la conexión del backend y la recuerda. */
  apply: (connection: Connection) => Promise<ApiResult<Connection>>;
}

export function useConnection(): ConnectionState {
  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState<Connection | null>(null);
  const setSaved = useWorkbenchStore((s) => s.setSavedConnection);

  useEffect(() => {
    let cancelled = false;
    void syncConnection(useWorkbenchStore.getState().savedConnection).then((c) => {
      if (cancelled) return;
      setConnection(c);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const apply = useCallback(
    async (next: Connection) => {
      const result = await connectionApi.put(next);
      if (result.ok) {
        setConnection(result.value);
        setSaved(result.value);
      }
      return result;
    },
    [setSaved],
  );

  return { loading, connection, apply };
}
