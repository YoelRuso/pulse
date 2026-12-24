// Registro de los canales IPC de la app: todos pasan por aquí para que ninguno olvide comprobar
// quién llama (ADR 0004).
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isAllowedNavigation } from './security.js';

/**
 * Devuelve la función que registra un canal: comprueba el remitente y, si algo falla, responde con
 * un error genérico. Electron reenvía a la ventana el mensaje del error, y los de `fs` llevan la
 * ruta absoluta.
 */
export function guardedHandle(appOrigin: string) {
  return <A extends unknown[], R>(
    channel: string,
    run: (event: IpcMainInvokeEvent, ...args: A) => Promise<R>,
  ) => {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      const url = event.senderFrame?.url ?? '';
      if (!isAllowedNavigation(url, appOrigin)) throw new Error('Remitente no permitido');
      try {
        return await run(event, ...(args as A));
      } catch {
        throw new Error('No se pudo completar la operación');
      }
    });
  };
}
