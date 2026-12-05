// Dónde corre el front: en la app de escritorio el preload expone `window.pulse`
// (packages/desktop/src/preload). En el navegador no existe.
import { DirListing, FileContent, ProjectInfo } from '@pulse/shared';

interface ProjectBridge {
  open: () => Promise<unknown>;
  current: () => Promise<unknown>;
  list: (dir: string) => Promise<unknown>;
  read: (file: string) => Promise<unknown>;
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
  };
}

export type ProjectApi = NonNullable<ReturnType<typeof projectApi>>;
