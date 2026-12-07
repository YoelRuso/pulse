// Estado de las colas espía del backend. Se lee al montar y al cambiar de conexión (cada
// LocalStack tiene las suyas); encenderlas o apagarlas tarda unos segundos, y mientras tanto no
// se lanza otra petición.
import type { SpyStatus } from '@pulse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSpies, setSpies } from './spiesClient.js';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Error desconocido');

/** @param connectionKey la conexión activa; `null` si todavía no hay nada que preguntar. */
export function useSpies(connectionKey: string | null) {
  // El estado leído lleva la clave a la que pertenece: al cambiar de conexión el anterior deja de
  // valer sin tener que resetearlo dentro del efecto.
  const [loaded, setLoaded] = useState<{ key: string; status: SpyStatus } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Un ref, porque dos clics seguidos llegan antes de que React repinte `busy`.
  const running = useRef(false);
  const keyRef = useRef(connectionKey);
  useEffect(() => {
    keyRef.current = connectionKey;
  });

  useEffect(() => {
    if (connectionKey === null) return;
    let stale = false;
    fetchSpies().then(
      (status) => {
        if (!stale) setLoaded({ key: connectionKey, status });
      },
      (e: unknown) => {
        if (!stale) setFailed({ key: connectionKey, message: messageOf(e) });
      },
    );
    return () => {
      stale = true;
    };
  }, [connectionKey]);

  const setEnabled = useCallback(async (enabled: boolean) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const status = await setSpies(enabled);
      const key = keyRef.current;
      if (key !== null) setLoaded({ key, status });
    } catch (e) {
      setActionError(messageOf(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  const status = loaded?.key === connectionKey ? loaded.status : null;
  const error = actionError ?? (failed?.key === connectionKey ? failed.message : null);
  return { status, busy, error, setEnabled };
}
