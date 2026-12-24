// `electron-updater` detrás de `UpdaterPort`. Lee de `app-update.yml` (lo escribe electron-builder
// al empaquetar) en qué repositorio están las versiones, y comprueba el sha512 de lo que descarga.
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseNotes } from './notes.js';
import type { UpdaterPort } from './service.js';

/** Solo se actualiza sola la app instalada: con el `.exe` en Windows o con el `.deb` en Linux. */
function isSupported(): boolean {
  if (!app.isPackaged) return false;
  const resource = (name: string) => path.join(process.resourcesPath, name);
  if (!existsSync(resource('app-update.yml'))) return false;
  if (process.platform === 'win32') return true;
  const type = resource('package-type');
  return (
    process.platform === 'linux' && existsSync(type) && readFileSync(type, 'utf8').trim() === 'deb'
  );
}

export function createUpdater(): UpdaterPort | null {
  if (!isSupported()) return null;

  // Nada se descarga ni se instala sin que se pida.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  // Por defecto manda un identificador fijo de esta instalación, para los despliegues graduales.
  // Pulse no los usa, y GitHub no tiene por qué recibirlo.
  autoUpdater.requestHeaders = { 'x-user-staging-id': 'pulse' };
  autoUpdater.logger = {
    info: () => undefined,
    warn: (message: unknown) => console.warn(message),
    error: (message: unknown) => console.error(message),
  };

  return {
    async check() {
      const result = await autoUpdater.checkForUpdates();
      if (!result?.isUpdateAvailable) return null;
      const { version, releaseNotes } = result.updateInfo;
      return { version, notes: parseNotes(typeof releaseNotes === 'string' ? releaseNotes : '') };
    },
    async download(onProgress) {
      const listener = ({ percent }: { percent: number }) => onProgress(percent);
      autoUpdater.on('download-progress', listener);
      try {
        await autoUpdater.downloadUpdate();
      } finally {
        autoUpdater.off('download-progress', listener);
      }
    },
    install() {
      // Los fallos no se lanzan: llegan como evento, antes de que `quitAndInstall` termine.
      const failures: Error[] = [];
      const listener = (error: Error) => failures.push(error);
      autoUpdater.on('error', listener);
      // En Windows, sin repetir las preguntas del instalador; en los dos, se vuelve a abrir.
      autoUpdater.quitAndInstall(true, true);
      autoUpdater.off('error', listener);
      if (failures[0]) throw failures[0];
    },
  };
}
