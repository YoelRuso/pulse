// Canales IPC del proyecto observado. Son los únicos por los que la ventana llega al disco, y solo
// para leer dentro de la carpeta elegida (ADR 0005). Cada canal comprueba quién llama y valida
// lo que recibe; la ruta absoluta del proyecto nunca se envía a la ventana.
import type { ProjectLoad } from '@pulse/server';
import { RelativePath, type ProjectInfo } from '@pulse/shared';
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isAllowedNavigation } from '../security.js';
import { ProjectAccess } from './access.js';
import { readProjectConfig } from './config.js';
import { loadRemembered, saveRemembered } from './remembered.js';

export const PROJECT_CHANNELS = {
  open: 'project:open',
  current: 'project:current',
  list: 'project:list',
  read: 'project:read',
  reload: 'project:reload',
} as const;

export interface ProjectIpcOptions {
  /** Origen de la ventana de la app: cualquier otro remitente se rechaza. */
  appOrigin: string;
  /** Archivo donde se recuerda el último proyecto. */
  rememberFile: string;
  /** Proyecto fijo para las pruebas E2E (solo sin empaquetar), sin pasar por el diálogo. */
  initialProject?: string | undefined;
  /** Recibe el `pulse.config.json` del proyecto al abrirlo y al recargarlo (ADR 0013). */
  onConfig?: (load: ProjectLoad | null) => void;
}

export function registerProjectIpc({
  appOrigin,
  rememberFile,
  initialProject,
  onConfig,
}: ProjectIpcOptions) {
  let project: ProjectAccess | null = null;

  /** Lee el fichero del proyecto abierto y se lo da al backend. Nunca falla: lo cuenta. */
  const applyConfig = async () => {
    if (!onConfig) return;
    onConfig(project ? await readProjectConfig(project) : null);
  };

  // Al arrancar se reabre el último proyecto, si la carpeta sigue existiendo.
  const ready = (async () => {
    const root = initialProject ?? (await loadRemembered(rememberFile));
    if (!root) return;
    try {
      project = await ProjectAccess.open(root);
    } catch {
      if (!initialProject) await saveRemembered(rememberFile, null);
    }
    await applyConfig();
  })();

  const info = (): ProjectInfo | null => (project ? { name: project.name } : null);

  /**
   * Registra un canal: comprueba el remitente y, si algo falla, responde con un error genérico.
   * Electron reenvía a la ventana el mensaje del error, y los de `fs` llevan la ruta absoluta.
   */
  const handle = <A extends unknown[], R>(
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

  const current = async () => {
    await ready;
    if (!project) throw new Error('No hay ningún proyecto abierto');
    return project;
  };

  handle(PROJECT_CHANNELS.open, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Abrir proyecto', properties: ['openDirectory' as const] };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const folder = result.filePaths[0];
    if (result.canceled || !folder) return info();
    project = await ProjectAccess.open(folder);
    await saveRemembered(rememberFile, project.root);
    await applyConfig();
    return info();
  });

  handle(PROJECT_CHANNELS.current, async () => {
    await ready;
    return info();
  });

  // «Recargar» vuelve a leer el `pulse.config.json`: no se vigilan los cambios en disco (ADR 0005).
  handle(PROJECT_CHANNELS.reload, async () => {
    await ready;
    await applyConfig();
    return info();
  });

  handle(PROJECT_CHANNELS.list, async (_event, dir: unknown) => {
    return (await current()).list(RelativePath.parse(dir));
  });

  handle(PROJECT_CHANNELS.read, async (_event, file: unknown) => {
    return (await current()).read(RelativePath.parse(file));
  });

  // Quien arranca espera a esto antes de abrir la ventana: así el front ya encuentra en el
  // backend la conexión que pide el proyecto.
  return { ready };
}
