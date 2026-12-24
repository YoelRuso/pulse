// Canales IPC de las actualizaciones (ADR 0017). La ventana pide cada paso y recibe el estado; no
// elige de dónde se descarga ni qué se instala.
import { z } from 'zod';
import { guardedHandle } from '../ipcGuard.js';
import type { UpdateService } from './service.js';

export const UPDATE_CHANNELS = {
  status: 'updates:status',
  check: 'updates:check',
  download: 'updates:download',
  install: 'updates:install',
  setAuto: 'updates:set-auto',
  /** Del proceso principal a la ventana, con cada cambio de estado. */
  changed: 'updates:changed',
} as const;

export function registerUpdatesIpc(appOrigin: string, service: UpdateService): void {
  const handle = guardedHandle(appOrigin);
  handle(UPDATE_CHANNELS.status, async () => service.status);
  handle(UPDATE_CHANNELS.check, () => service.check());
  handle(UPDATE_CHANNELS.download, () => service.download());
  handle(UPDATE_CHANNELS.install, () => service.install());
  handle(UPDATE_CHANNELS.setAuto, async (_event, auto: unknown) =>
    service.setAuto(z.boolean().parse(auto)),
  );
}
