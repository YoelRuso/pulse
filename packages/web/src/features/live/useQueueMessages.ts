// Mensajes de la cola elegida, refrescados mientras se mira. Se dejan de pedir al cambiar de
// recurso o al cerrar el detalle.
import type { QueueMessages } from '@pulse/shared';
import { useEffect, useState } from 'react';
import { fetchQueueMessages } from './queueMessagesClient.js';

/** Cada cuánto se vuelve a mirar la cola. */
export const QUEUE_REFRESH_MS = 2000;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Error desconocido');

/** @param id la cola elegida; `null` si no hay ninguna que mirar. */
export function useQueueMessages(id: string | null) {
  // Lo leído lleva la cola a la que pertenece: al cambiar de cola, lo anterior deja de valer.
  const [read, setRead] = useState<{
    id: string;
    data: QueueMessages | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (id === null) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const data = await fetchQueueMessages(id);
        if (!stopped) setRead({ id, data, error: null });
      } catch (e) {
        // Se conserva lo último que se leyó: un fallo pasajero no vacía la lista.
        if (!stopped)
          setRead((prev) => ({
            id,
            data: prev?.id === id ? prev.data : null,
            error: messageOf(e),
          }));
      }
      if (!stopped) timer = setTimeout(() => void load(), QUEUE_REFRESH_MS);
    };
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id]);

  const current = read?.id === id ? read : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: id !== null && current === null,
  };
}
