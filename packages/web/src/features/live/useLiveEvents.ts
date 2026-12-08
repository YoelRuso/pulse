// Escucha `GET /api/events` mientras la conexión está lista. Al cambiar de conexión el backend
// ya reparte lo del LocalStack nuevo por el mismo canal, pero se vuelve a abrir para empezar
// limpio. Si el canal se corta se vuelve a abrir solo (`liveChannel.ts`), y el estado que
// devuelve dice si se ha perdido.
import type { LiveEvent } from '@pulse/shared';
import { useEffect, useRef, useState } from 'react';
import { eventSourceChannel, watchChannel, type ChannelStatus } from './liveChannel.js';
import { parseLiveEvent } from './liveEvents.js';

/**
 * @param connectionKey la conexión activa; `null` mientras se sincroniza con el backend o si no
 *   hay backend.
 * @param onEvent recibe cada evento válido. Puede cambiar en cada render.
 * @returns el estado del canal de la conexión activa.
 */
export function useLiveEvents(
  connectionKey: string | null,
  onEvent: (event: LiveEvent) => void,
): ChannelStatus {
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });
  // El estado va con la conexión a la que pertenece: al cambiarla, el anterior ya no cuenta.
  const [channel, setChannel] = useState<{ key: string; status: ChannelStatus } | null>(null);

  useEffect(() => {
    if (connectionKey === null) return;
    return watchChannel(
      eventSourceChannel('/api/events'),
      (data) => {
        const event = parseLiveEvent(data);
        if (event) handler.current(event);
      },
      (status) => setChannel({ key: connectionKey, status }),
    );
  }, [connectionKey]);

  if (connectionKey === null) return 'off';
  return channel?.key === connectionKey ? channel.status : 'connecting';
}
