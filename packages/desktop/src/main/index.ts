// Proceso principal de la app de escritorio: arranca el backend dentro de Electron y abre la
// ventana con el front. Las reglas de seguridad siguen la guía oficial de Electron (ADR 0004).
import { buildApp, loadConfig } from '@pulse/server';
import { app, BrowserWindow, session, shell } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ALLOWED_PERMISSIONS, isAllowedNavigation, isExternalLink } from './security.js';

/** En desarrollo la ventana carga el Vite del front para tener recarga en caliente. */
const DEV = process.argv.includes('--dev');
const DEV_URL = 'http://localhost:5173';

let mainWindow: BrowserWindow | null = null;
let server: ReturnType<typeof buildApp> | null = null;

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
    server = buildApp(config, { logLevel: 'warn' });
    await server.listen({ port: config.port, host: '127.0.0.1' });
    return DEV_URL;
  }

  // Puerto libre aleatorio: no choca con `pnpm dev` ni con otra copia de Pulse.
  server = buildApp(config, { staticDir: staticDir(), logLevel: 'warn' });
  await server.listen({ port: 0, host: '127.0.0.1' });
  const address = server.server.address();
  if (!address || typeof address === 'string') throw new Error('El backend no tiene puerto');
  return `http://127.0.0.1:${address.port}`;
}

function hardenSessions(appOrigin: string) {
  const deny = (permission: string) => ALLOWED_PERMISSIONS.has(permission);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(deny(permission)),
  );
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => deny(permission));

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event, url) => {
      if (!isAllowedNavigation(url, appOrigin)) event.preventDefault();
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
      await createWindow(appOrigin);
    } catch (error) {
      console.error('No se pudo arrancar Pulse', error);
      app.exit(1);
    }
  });

  app.on('window-all-closed', () => app.quit());

  // Cierra el backend antes de salir para liberar el puerto.
  let closing = false;
  app.on('before-quit', (event) => {
    if (closing || !server) return;
    closing = true;
    event.preventDefault();
    server.close().finally(() => app.quit());
  });
}
