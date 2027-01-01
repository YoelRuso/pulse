// Canales IPC del proyecto observado. Son los únicos por los que la ventana llega al disco, y solo
// para leer dentro de la carpeta elegida (ADR 0005). Cada canal comprueba quién llama y valida
// lo que recibe; la ruta absoluta del proyecto nunca se envía a la ventana. Los recientes de la
// pantalla de inicio le llegan con un id opaco (`recent.ts`).
import type { ProjectLoad } from '@pulse/server';
import {
  OwnScenarios,
  ProjectAnalysis,
  ProjectConfig,
  RecentProjectId,
  RelativePath,
  type ProjectConfigStatus,
  type ProjectInfo,
} from '@pulse/shared';
import { z } from 'zod';
import { BrowserWindow, dialog } from 'electron';
import { guardedHandle } from '../ipcGuard.js';
import { ProjectAccess } from './access.js';
import { collectProject } from './analyze/collect.js';
import { analyzeProject } from './analyze/detect.js';
import { readProjectConfig, type SourcedLoad } from './config.js';
import {
  describeRecent,
  loadRecent,
  migrateRemembered,
  recentId,
  recentReducers,
  saveRecent,
  type RecentEntry,
} from './recent.js';
import { StoredScenarios } from './scenarios.js';
import { exportConfig, StoredConfigs } from './stored.js';

export const PROJECT_CHANNELS = {
  open: 'project:open',
  current: 'project:current',
  list: 'project:list',
  read: 'project:read',
  reload: 'project:reload',
  recent: 'project:recent',
  openRecent: 'project:open-recent',
  forget: 'project:forget',
  analyze: 'project:analyze',
  config: 'project:config',
  saveConfig: 'project:save-config',
  exportConfig: 'project:export-config',
  scenarios: 'project:scenarios',
  saveScenarios: 'project:save-scenarios',
} as const;

export interface ProjectIpcOptions {
  /** Origen de la ventana de la app: cualquier otro remitente se rechaza. */
  appOrigin: string;
  /** Archivo con los proyectos recientes, en la carpeta de datos de la app. */
  recentFile: string;
  /** Carpeta de las configuraciones que guarda el asistente, una por proyecto (ADR 0014). */
  configsDir: string;
  /** Carpeta de los escenarios que guarda el usuario, un fichero por proyecto (ADR 0020). */
  scenariosDir: string;
  /** El archivo de versiones anteriores, con solo el último proyecto: se migra a la lista. */
  legacyRememberFile?: string | undefined;
  /** Proyecto fijo para las pruebas E2E (solo sin empaquetar), sin pasar por el diálogo. */
  initialProject?: string | undefined;
  /** Recibe el `pulse.config.json` del proyecto al abrirlo y al recargarlo (ADR 0013). */
  onConfig?: (load: ProjectLoad | null) => void;
}

export function registerProjectIpc({
  appOrigin,
  recentFile,
  configsDir,
  scenariosDir,
  legacyRememberFile,
  initialProject,
  onConfig,
}: ProjectIpcOptions) {
  let project: ProjectAccess | null = null;
  let recent: RecentEntry[] = [];
  const stored = new StoredConfigs(configsDir);
  const ownScenarios = new StoredScenarios(scenariosDir);
  /** Lo último leído: el asistente lo consulta sin volver al disco. */
  let loaded: SourcedLoad | null = null;

  /** Lee la configuración del proyecto abierto y se la da al backend. Nunca falla: lo cuenta. */
  const applyConfig = async () => {
    loaded = project ? await readProjectConfig(project, await stored.read(project.root)) : null;
    onConfig?.(loaded);
  };

  const configStatus = (): ProjectConfigStatus => ({
    source: loaded?.source ?? null,
    config: loaded?.config ?? null,
    ...(loaded?.issue ? { issue: loaded.issue.slice(0, 500) } : {}),
  });

  /** Abre una carpeta como proyecto y la pone la primera de los recientes. */
  const openFolder = async (root: string) => {
    project = await ProjectAccess.open(root);
    recent = recentReducers.touch(recent, project.root, new Date());
    await saveRecent(recentFile, recent);
    await applyConfig();
  };

  // Al arrancar no se abre nada: la ventana enseña la pantalla de proyectos. Solo las E2E
  // entran con un proyecto fijo.
  const ready = (async () => {
    recent = await loadRecent(recentFile);
    if (recent.length === 0 && legacyRememberFile) {
      recent = await migrateRemembered(legacyRememberFile, new Date());
      if (recent.length > 0) await saveRecent(recentFile, recent);
    }
    if (!initialProject) return;
    project = await ProjectAccess.open(initialProject);
    await applyConfig();
  })();

  const info = (): ProjectInfo | null => (project ? { name: project.name } : null);

  const handle = guardedHandle(appOrigin);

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
    await openFolder(folder);
    return info();
  });

  handle(PROJECT_CHANNELS.recent, async () => {
    await ready;
    return describeRecent(recent);
  });

  // La ventana solo puede abrir lo que ya está en la lista, por su id: nunca una ruta suya.
  handle(PROJECT_CHANNELS.openRecent, async (_event, id: unknown) => {
    await ready;
    const entry = recentReducers.find(recent, RecentProjectId.parse(id));
    if (!entry) throw new Error('No está entre los recientes');
    await openFolder(entry.root);
    return info();
  });

  // Quitarlo de la lista no toca la carpeta.
  handle(PROJECT_CHANNELS.forget, async (_event, id: unknown) => {
    await ready;
    recent = recentReducers.forget(recent, RecentProjectId.parse(id));
    await saveRecent(recentFile, recent);
    return describeRecent(recent);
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

  // Analiza el proyecto abierto para proponer su pulse.config.json. Solo lee, como los demás.
  handle(PROJECT_CHANNELS.analyze, async () => {
    return ProjectAnalysis.parse(analyzeProject(await collectProject(await current())));
  });

  handle(PROJECT_CHANNELS.config, async () => {
    await current();
    return configStatus();
  });

  // Guarda en Pulse lo que el usuario ha revisado en el asistente. Si el proyecto tiene su propio
  // fichero no se guarda nada: no se usaría.
  handle(PROJECT_CHANNELS.saveConfig, async (_event, config: unknown) => {
    const open = await current();
    const valid = ProjectConfig.parse(config);
    if (loaded?.source === 'project') throw new Error('El proyecto ya tiene su fichero');
    await stored.write(open.root, valid);
    await applyConfig();
    return configStatus();
  });

  // La única escritura en el proyecto observado: su pulse.config.json, con lo guardado en Pulse,
  // y solo cuando el usuario lo pide (ADR 0014). Si ya existe, responde `exists` sin tocarlo.
  handle(PROJECT_CHANNELS.exportConfig, async (_event, overwrite: unknown) => {
    const open = await current();
    const config = await stored.read(open.root);
    if (!config) throw new Error('No hay configuración guardada');
    const result = await exportConfig(open, config, z.boolean().parse(overwrite));
    if (result === 'written') await applyConfig();
    return result;
  });

  // Los escenarios del usuario para este proyecto (ADR 0020). Viven en Pulse, nunca en la carpeta.
  const ownOf = async (root: string): Promise<OwnScenarios> => ({
    project: recentId(root),
    scenarios: await ownScenarios.read(root),
  });
  handle(PROJECT_CHANNELS.scenarios, async () => ownOf((await current()).root));

  handle(PROJECT_CHANNELS.saveScenarios, async (_event, own: unknown) => {
    const { root } = await current();
    const valid = OwnScenarios.parse(own);
    if (valid.project !== recentId(root)) throw new Error('Son de otro proyecto');
    await ownScenarios.write(root, valid.scenarios);
    return ownOf(root);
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
