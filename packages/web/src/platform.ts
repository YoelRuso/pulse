// Dónde corre el front: en la app de escritorio el preload expone `window.pulse`
// (packages/desktop/src/preload). En el navegador no existe.
import {
  DirListing,
  ExportResult,
  FileContent,
  OwnScenarios,
  ProjectAnalysis,
  ProjectConfigStatus,
  ProjectInfo,
  RecentProject,
  UpdateStatus,
  type ProjectConfig,
} from '@pulse/shared';

interface ProjectBridge {
  open: () => Promise<unknown>;
  current: () => Promise<unknown>;
  list: (dir: string) => Promise<unknown>;
  read: (file: string) => Promise<unknown>;
  reload: () => Promise<unknown>;
  recent: () => Promise<unknown>;
  openRecent: (id: string) => Promise<unknown>;
  forget: (id: string) => Promise<unknown>;
  analyze: () => Promise<unknown>;
  config: () => Promise<unknown>;
  saveConfig: (config: unknown) => Promise<unknown>;
  exportConfig: (overwrite: boolean) => Promise<unknown>;
  scenarios: () => Promise<unknown>;
  saveScenarios: (own: unknown) => Promise<unknown>;
}

interface UpdatesBridge {
  status: () => Promise<unknown>;
  check: () => Promise<unknown>;
  download: () => Promise<unknown>;
  install: () => Promise<unknown>;
  setAuto: (auto: boolean) => Promise<unknown>;
  onChange: (listener: (status: unknown) => void) => () => void;
}

export interface PulseBridge {
  isDesktop: true;
  platform: string;
  project: ProjectBridge;
  updates: UpdatesBridge;
}

declare global {
  interface Window {
    pulse?: PulseBridge;
  }
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.pulse?.isDesktop === true;
}

/**
 * La app de escritorio en Windows no tiene barra de título del sistema: la cabecera hace de barra
 * (se arrastra para mover la ventana) y los botones de la ventana se dibujan sobre ella, a la
 * derecha. Ver `CUSTOM_TITLE_BAR` en el proceso principal.
 */
export function hasCustomTitleBar(): boolean {
  return isDesktop() && window.pulse?.platform === 'win32';
}

/**
 * Acceso al proyecto abierto en la app de escritorio, con las respuestas validadas: lo que llega
 * por IPC se trata como cualquier entrada externa. `null` en el navegador.
 */
export function projectApi() {
  const bridge = typeof window === 'undefined' ? undefined : window.pulse?.project;
  if (!bridge) return null;
  const nullableInfo = ProjectInfo.nullable();
  return {
    open: async () => nullableInfo.parse(await bridge.open()),
    current: async () => nullableInfo.parse(await bridge.current()),
    list: async (dir: string) => DirListing.parse(await bridge.list(dir)),
    read: async (file: string) => FileContent.parse(await bridge.read(file)),
    /** Vuelve a leer el `pulse.config.json` del proyecto (ADR 0013). */
    reload: async () => nullableInfo.parse(await bridge.reload()),
    /** Los proyectos recientes, para la pantalla de inicio. */
    recent: async () => RecentProject.array().parse(await bridge.recent()),
    openRecent: async (id: string) => nullableInfo.parse(await bridge.openRecent(id)),
    /** Lo quita de la lista; la carpeta no se toca. */
    forget: async (id: string) => RecentProject.array().parse(await bridge.forget(id)),
    /** Lo que propone el análisis de la carpeta para su `pulse.config.json`. */
    analyze: async () => ProjectAnalysis.parse(await bridge.analyze()),
    /** De dónde sale la configuración del proyecto abierto y cuál es (ADR 0014). */
    config: async () => ProjectConfigStatus.parse(await bridge.config()),
    /** Guarda en Pulse la configuración revisada en el asistente y la aplica. */
    saveConfig: async (config: ProjectConfig) =>
      ProjectConfigStatus.parse(await bridge.saveConfig(config)),
    /** Escribe `pulse.config.json` en el proyecto; con `false` no pisa uno que ya exista. */
    exportConfig: async (overwrite: boolean) =>
      ExportResult.parse(await bridge.exportConfig(overwrite)),
    /** Los escenarios que el usuario ha guardado en Pulse para este proyecto (ADR 0020). */
    scenarios: async () => OwnScenarios.parse(await bridge.scenarios()),
    /** Los sustituye todos. Falla si el proyecto abierto ya es otro. */
    saveScenarios: async (own: OwnScenarios) => OwnScenarios.parse(await bridge.saveScenarios(own)),
  };
}

export type ProjectApi = NonNullable<ReturnType<typeof projectApi>>;

/** Las actualizaciones de la app de escritorio (ADR 0017). `null` en el navegador. */
export function updatesApi() {
  const bridge = typeof window === 'undefined' ? undefined : window.pulse?.updates;
  if (!bridge) return null;
  return {
    status: async () => UpdateStatus.parse(await bridge.status()),
    check: async () => UpdateStatus.parse(await bridge.check()),
    download: async () => UpdateStatus.parse(await bridge.download()),
    install: async () => UpdateStatus.parse(await bridge.install()),
    setAuto: async (auto: boolean) => UpdateStatus.parse(await bridge.setAuto(auto)),
    onChange: (listener: (status: UpdateStatus) => void) =>
      bridge.onChange((raw) => {
        const status = UpdateStatus.safeParse(raw);
        if (status.success) listener(status.data);
      }),
  };
}

export type UpdatesApi = NonNullable<ReturnType<typeof updatesApi>>;
