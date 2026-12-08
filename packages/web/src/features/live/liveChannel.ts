// Canal de `GET /api/events` (ADR 0008), con su estado. El navegador reconecta solo cuando el
// flujo se corta, pero hay dos casos que no resuelve:
// - Si recibe un error HTTP (el 502 del proxy de Vite con el backend caído) se rinde para siempre.
// - Si el backend cae detrás del proxy de Vite, el proxy puede dejar la conexión abierta y muda:
//   el navegador no se entera de nada. Por eso el backend late (`HEARTBEAT_EVENT`) y aquí se da
//   el canal por perdido si pasa un rato sin señal.
// En los dos casos se vuelve a abrir con espera creciente, y se avisa si el corte dura, para que
// la cabecera no siga diciendo que todo va bien.
import { HEARTBEAT_EVENT, HEARTBEAT_MS } from '@pulse/shared';

/** `off`: no hay canal (sin backend); `connecting`: aún no se ha abierto nunca. */
export type ChannelStatus = 'off' | 'connecting' | 'open' | 'lost';

/** Un corte más largo que esto se avisa; uno más corto (el backend reinicia) pasa sin ruido. */
export const LOST_AFTER_MS = 5000;
/** Sin ninguna señal durante tres latidos, el canal está muerto aunque siga abierto. */
export const SILENT_AFTER_MS = HEARTBEAT_MS * 3;
/**
 * Esperas antes de volver a abrir un canal cerrado. El backend es local: un intento no cuesta nada,
 * y tras un reinicio hay que volver pronto.
 */
export const RETRY_MS: readonly number[] = [1000, 2000, 5000, 10_000];

export interface ChannelHandlers {
  onOpen: () => void;
  onMessage: (data: string) => void;
  /** El latido: el canal sigue vivo aunque no haya nada nuevo. */
  onHeartbeat: () => void;
  /** `closed`: el navegador se ha rendido y no volverá a intentarlo por su cuenta. */
  onError: (closed: boolean) => void;
}

/** Abre el canal y devuelve cómo cerrarlo. En la app es un `EventSource`; en las pruebas, un doble. */
export type OpenChannel = (handlers: ChannelHandlers) => { close: () => void };

export function eventSourceChannel(url: string): OpenChannel {
  return ({ onOpen, onMessage, onHeartbeat, onError }) => {
    const source = new EventSource(url);
    source.onopen = () => onOpen();
    source.onmessage = (message: MessageEvent<string>) => onMessage(message.data);
    source.addEventListener(HEARTBEAT_EVENT, () => onHeartbeat());
    source.onerror = () => onError(source.readyState === EventSource.CLOSED);
    return source;
  };
}

/**
 * Mantiene el canal abierto hasta que se llama a la función devuelta. `onStatus` recibe cada
 * cambio de estado: `open` al abrir, y `lost` si después de haberse abierto se queda mudo o se
 * corta y no vuelve en `LOST_AFTER_MS`.
 */
export function watchChannel(
  open: OpenChannel,
  onMessage: (data: string) => void,
  onStatus: (status: ChannelStatus) => void,
): () => void {
  let channel: { close: () => void } | null = null;
  let stopped = false;
  let opened = false;
  let lost = false;
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let lostTimer: ReturnType<typeof setTimeout> | undefined;
  let silentTimer: ReturnType<typeof setTimeout> | undefined;

  const markLost = () => {
    clearTimeout(lostTimer);
    lostTimer = undefined;
    if (lost) return;
    lost = true;
    onStatus('lost');
  };

  /** Cierra el canal y lo vuelve a abrir tras la espera que toque. */
  const reopenLater = () => {
    clearTimeout(silentTimer);
    channel?.close();
    channel = null;
    if (retryTimer !== undefined) return;
    const wait = RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)];
    attempt += 1;
    retryTimer = setTimeout(connect, wait);
  };

  /** Hay señal: el canal está vivo. Si se calla demasiado tiempo, está muerto. */
  const alive = () => {
    clearTimeout(silentTimer);
    silentTimer = setTimeout(() => {
      markLost();
      reopenLater();
    }, SILENT_AFTER_MS);
  };

  function connect() {
    retryTimer = undefined;
    if (stopped) return;
    channel = open({
      onOpen: () => {
        if (stopped) return;
        opened = true;
        lost = false;
        attempt = 0;
        clearTimeout(lostTimer);
        lostTimer = undefined;
        alive();
        onStatus('open');
      },
      onMessage: (data) => {
        if (stopped) return;
        alive();
        onMessage(data);
      },
      onHeartbeat: () => {
        if (!stopped) alive();
      },
      onError: (closed) => {
        if (stopped) return;
        clearTimeout(silentTimer);
        // Solo se avisa de lo que se ha perdido: si nunca se abrió, el descubrimiento ya explica
        // que no hay backend.
        if (opened && !lost && lostTimer === undefined) {
          lostTimer = setTimeout(markLost, LOST_AFTER_MS);
        }
        if (closed) reopenLater();
      },
    });
  }

  connect();
  return () => {
    stopped = true;
    clearTimeout(retryTimer);
    clearTimeout(lostTimer);
    clearTimeout(silentTimer);
    channel?.close();
    channel = null;
  };
}
