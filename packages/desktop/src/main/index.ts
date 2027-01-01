// Proceso principal de la app de escritorio: arranca el backend dentro de Electron y abre la
// ventana con el front. Las reglas de seguridad siguen la guía oficial de Electron (ADR 0004).
import { buildApp, loadConfig, ProjectState } from '@pulse/server';
import { app, BrowserWindow, dialog, session, shell } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { listenOnRememberedPort } from './port.js';
import { registerProjectIpc } from './project/ipc.js';
import { closeWithin, QUIT_TIMEOUT_MS } from './quit.js';
import { ALLOWED_PERMISSIONS, isAllowedNavigation, isExternalLink } from './security.js';
import { registerUpdatesIpc, UPDATE_CHANNELS } from './updates/ipc.js';
import { loadPrefs, savePrefs } from './updates/prefs.js';
import { UpdateService } from './updates/service.js';
import { createUpdater } from './updates/updater.js';

/** En desarrollo la ventana carga el Vite del front para tener recarga en caliente. */
const DEV = process.argv.includes('--dev');
const DEV_URL = 'http://localhost:5173';
/** Barra de título propia: solo en Windows, que es donde se distribuye la app. */
const CUSTOM_TITLE_BAR = process.platform === 'win32';
/**
 * Alto de los botones del sistema: la cabecera del front mide 56 px (`h-14` en AppHeader) y se
 * deja fuera su borde inferior, que si no quedaría tapado bajo los botones.
 */
const TITLE_BAR_HEIGHT = 55;

let mainWindow: BrowserWindow | null = null;
let server: ReturnType<typeof buildApp> | null = null;
/** El proyecto abierto y su `pulse.config.json`: lo lee el canal del proyecto y lo usa el backend. */
const project = new ProjectState();

/** El front compilado: dentro del instalador, o el `dist` de packages/web al probar sin empaquetar. */
function staticDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'web')
    : path.join(__dirname, '..', '..', 'web', 'dist');
}

/** Arranca el backend y devuelve el origen que carga la ventana. */
async function startBackend(): Promise<string> {
  if (DEV) {
    // Mismo `.env` que `pnpm dev`; empaquetada, la app usa el entorno del sistema.
    const envFile = path.join(__dirname, '..', '..', '..', '.env');
    if (existsSync(envFile)) process.loadEnvFile(envFile);
  }
  const config = loadConfig();

  if (DEV) {
    // Vite reenvía /api al puerto configurado (4700).
    server = buildApp(config, { logLevel: 'warn', project });
    await server.listen({ port: config.port, host: '127.0.0.1' });
    return DEV_URL;
  }

  // El mismo puerto en cada arranque, para que la ventana conserve sus preferencias (ADR 0021).
  const backend = buildApp(config, { staticDir: staticDir(), logLevel: 'warn', project });
  server = backend;
  await listenOnRememberedPort(path.join(app.getPath('userData'), 'port.json'), (port) =>
    backend.listen({ port, host: '127.0.0.1' }),
  );
  const address = backend.server.address();
  if (!address || typeof address === 'string') throw new Error('El backend no tiene puerto');
  return `http://127.0.0.1:${address.port}`;
}

let stopping: Promise<void> | null = null;
/** Cierra el backend, una sola vez aunque se pida al actualizar y al salir. */
function stopBackend(): Promise<void> {
  stopping ??= closeWithin(server?.close() ?? Promise.resolve(), QUIT_TIMEOUT_MS).then((closed) => {
    if (!closed) console.warn('El backend no se cerró a tiempo; se sale igualmente');
  });
  return stopping;
}

function hardenSessions(appOrigin: string) {
  const isAllowed = (permission: string) => ALLOWED_PERMISSIONS.has(permission);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(isAllowed(permission)),
  );
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => isAllowed(permission));

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, url) => {
      if (isAllowedNavigation(url, appOrigin)) return;
      event.preventDefault();
      // Los enlaces https se abren en el navegador del sistema, no dentro de la app.
      if (isExternalLink(url)) void shell.openExternal(url);
    });
    contents.on('will-redirect', (event, url) => {
      if (!isAllowedNavigation(url, appOrigin)) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (isExternalLink(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
  });
}

async function createWindow(appOrigin: string) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'Pulse',
    backgroundColor: '#0E1116', // sin destello blanco al abrir
    autoHideMenuBar: true,
    // En Windows, la cabecera de Pulse hace de barra de título: sin la franja del sistema (que
    // toma el color de acento de Windows) y con los botones de la ventana sobre la cabecera.
    ...(CUSTOM_TITLE_BAR
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: '#12161C', // --color-panel, el fondo de la cabecera
            symbolColor: '#C5CED8', // --color-soft
            height: TITLE_BAR_HEIGHT,
          },
        }
      : {}),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  await loadWithRetry(mainWindow, `${appOrigin}/`);
}

/** En desarrollo Vite puede tardar en arrancar: se reintenta unos segundos. */
async function loadWithRetry(win: BrowserWindow, url: string) {
  const attempts = DEV ? 30 : 1;
  for (let i = 1; ; i++) {
    try {
      await win.loadURL(url);
      return;
    } catch (error) {
      if (i >= attempts) throw error;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

// La versión sin empaquetar (desarrollo y E2E) usa su propia carpeta de datos: si no, el bloqueo
// de instancia única la cerraría al arrancar con la Pulse instalada abierta, y las dos
// compartirían preferencias y proyecto recordado.
// Las E2E traen la suya, para empezar siempre igual.
if (!app.isPackaged) {
  app.setPath('userData', process.env.PULSE_E2E_DATA || `${app.getPath('userData')}-desarrollo`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      const appOrigin = await startBackend();
      hardenSessions(appOrigin);
      const { ready } = registerProjectIpc({
        appOrigin,
        recentFile: path.join(app.getPath('userData'), 'recent-projects.json'),
        configsDir: path.join(app.getPath('userData'), 'project-configs'),
        scenariosDir: path.join(app.getPath('userData'), 'project-scenarios'),
        legacyRememberFile: path.join(app.getPath('userData'), 'project.json'),
        // Solo para las E2E: un proyecto fijo sin pasar por el diálogo nativo.
        initialProject: app.isPackaged ? undefined : process.env.PULSE_E2E_PROJECT,
        onConfig: (load) => project.set(load),
      });
      const updatesFile = path.join(app.getPath('userData'), 'updates.json');
      const prefs = await loadPrefs(updatesFile);
      // El intento anterior se cuenta una vez.
      if (prefs.attempt)
        await savePrefs(updatesFile, { ...prefs, attempt: null }).catch(() => undefined);
      const updates = new UpdateService({
        version: app.getVersion(),
        updater: createUpdater(stopBackend),
        prefs,
        savePrefs: (value) => savePrefs(updatesFile, value),
        onChange: (status) => mainWindow?.webContents.send(UPDATE_CHANNELS.changed, status),
      });
      registerUpdatesIpc(appOrigin, updates);
      await ready;
      await createWindow(appOrigin);
      if (updates.status.auto) void updates.check({ silent: true });
    } catch (error) {
      console.error('No se pudo arrancar Pulse', error);
      // Empaquetada no hay consola: se avisa con un diálogo antes de salir.
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox('No se pudo arrancar Pulse', message);
      app.exit(1);
    }
  });

  app.on('window-all-closed', () => app.quit());

  // Cierra el backend antes de salir para liberar el puerto. Si no termina a tiempo se sale igual:
  // al acabar el proceso el sistema libera el puerto, y una app que no se cierra es peor.
  let closing = false;
  app.on('before-quit', (event) => {
    if (closing || !server) return;
    closing = true;
    event.preventDefault();
    void stopBackend().then(() => app.quit());
  });
}
