// Canales IPC del proyecto observado. Son los únicos por los que la ventana llega al disco, y solo
// para leer dentro de la carpeta elegida (ADR 0005). Cada canal comprueba quién llama y valida
// lo que recibe; la ruta absoluta del proyecto nunca se envía a la ventana.
import { RelativePath, type ProjectInfo } from '@pulse/shared';
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isAllowedNavigation } from '../security.js';
import { ProjectAccess } from './access.js';
import { loadRemembered, saveRemembered } from './remembered.js';

export const PROJECT_CHANNELS = {
  open: 'project:open',
  current: 'project:current',
  list: 'project:list',
  read: 'project:read',
} as const;

export interface ProjectIpcOptions {
  /** Origen de la ventana de la app: cualquier otro remitente se rechaza. */
  appOrigin: string;
  /** Archivo donde se recuerda el último proyecto. */
  rememberFile: string;
  /** Proyecto fijo para las pruebas E2E (solo sin empaquetar), sin pasar por el diálogo. */
  initialProject?: string | undefined;
}

export function registerProjectIpc({ appOrigin, rememberFile, initialProject }: ProjectIpcOptions) {
  let project: ProjectAccess | null = null;

  // Al arrancar se reabre el último proyecto, si la carpeta sigue existiendo.
  const ready = (async () => {
    const root = initialProject ?? (await loadRemembered(rememberFile));
    if (!root) return;
    try {
      project = await ProjectAccess.open(root);
    } catch {
      if (!initialProject) await saveRemembered(rememberFile, null);
    }
  })();

  const info = (): ProjectInfo | null => (project ? { name: project.name } : null);

  const guard = (event: IpcMainInvokeEvent) => {
    const url = event.senderFrame?.url ?? '';
    if (!isAllowedNavigation(url, appOrigin)) throw new Error('Remitente no permitido');
  };

  const current = async () => {
    await ready;
    if (!project) throw new Error('No hay ningún proyecto abierto');
    return project;
  };

  ipcMain.handle(PROJECT_CHANNELS.open, async (event) => {
    guard(event);
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = { title: 'Abrir proyecto', properties: ['openDirectory' as const] };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const folder = result.filePaths[0];
    if (result.canceled || !folder) return info();
    project = await ProjectAccess.open(folder);
    await saveRemembered(rememberFile, project.root);
    return info();
  });

  ipcMain.handle(PROJECT_CHANNELS.current, async (event) => {
    guard(event);
    await ready;
    return info();
  });

  ipcMain.handle(PROJECT_CHANNELS.list, async (event, dir: unknown) => {
    guard(event);
    return (await current()).list(RelativePath.parse(dir));
  });

  ipcMain.handle(PROJECT_CHANNELS.read, async (event, file: unknown) => {
    guard(event);
    return (await current()).read(RelativePath.parse(file));
  });
}
