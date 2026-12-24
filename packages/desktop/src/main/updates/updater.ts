// `electron-updater` detrás de `UpdaterPort`. Lee de `app-update.yml` (lo escribe electron-builder
// al empaquetar) en qué repositorio están las versiones, y comprueba el sha512 de lo que descarga.
import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { installDeb } from './installDeb.js';
import { parseNotes } from './notes.js';
import { InstallError, type UpdaterPort } from './service.js';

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

/** `stopBackend` cierra el backend y espera a que recoja lo suyo (las colas espía). */
export function createUpdater(stopBackend: () => Promise<unknown>): UpdaterPort | null {
  try {
    return isSupported() ? electronUpdater(stopBackend) : null;
  } catch (error) {
    // Sin actualizaciones Pulse sigue sirviendo: que no impida abrirlo.
    console.error('No se pudieron preparar las actualizaciones', error);
    return null;
  }
}

function electronUpdater(stopBackend: () => Promise<unknown>): UpdaterPort {
  let downloaded: string | undefined;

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
        [downloaded] = await autoUpdater.downloadUpdate();
      } finally {
        autoUpdater.off('download-progress', listener);
      }
    },
    async install() {
      if (!downloaded || !existsSync(downloaded))
        throw new InstallError('missing', 'No está el instalador descargado');
      if (process.platform === 'linux') {
        // Con la app abierta: si no se instala, sigue funcionando y puede decirlo.
        await installDeb(downloaded);
        app.relaunch();
        app.quit();
        return;
      }
      // El instalador de Windows cierra a la fuerza lo que quede de Pulse al segundo de empezar.
      await stopBackend();
      // Si no llega a arrancar, el aviso viene cuando ya se está saliendo: se vuelve a abrir, y el
      // intento apuntado lo cuenta.
      autoUpdater.once('error', () => app.relaunch());
      // Sin repetir las preguntas del instalador, y abriendo Pulse al terminar.
      autoUpdater.quitAndInstall(true, true);
    },
  };
}
