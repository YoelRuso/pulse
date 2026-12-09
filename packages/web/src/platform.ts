// Dónde corre el front: en la app de escritorio el preload expone `window.pulse`
// (packages/desktop/src/preload). En el navegador no existe.
import {
  DirListing,
  FileContent,
  ProjectAnalysis,
  ProjectInfo,
  RecentProject,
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
}

export interface PulseBridge {
  isDesktop: true;
  platform: string;
  project: ProjectBridge;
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
  };
}

export type ProjectApi = NonNullable<ReturnType<typeof projectApi>>;
