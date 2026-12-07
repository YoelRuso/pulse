// Escucha `GET /api/events` mientras la conexión está lista. Al cambiar de conexión el backend
// ya reparte lo del LocalStack nuevo por el mismo canal, pero se vuelve a abrir para empezar
// limpio. Si el canal se corta, el navegador reconecta solo (el backend pide 3 s).
import type { LiveEvent } from '@pulse/shared';
import { useEffect, useRef } from 'react';
import { parseLiveEvent } from './liveEvents.js';

/**
 * @param connectionKey la conexión activa; `null` mientras se sincroniza con el backend.
 * @param onEvent recibe cada evento válido. Puede cambiar en cada render.
 */
export function useLiveEvents(connectionKey: string | null, onEvent: (event: LiveEvent) => void) {
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });

  useEffect(() => {
    if (connectionKey === null) return;
    const source = new EventSource('/api/events');
    source.onmessage = (message: MessageEvent<string>) => {
      const event = parseLiveEvent(message.data);
      if (event) handler.current(event);
    };
    return () => source.close();
  }, [connectionKey]);
}
