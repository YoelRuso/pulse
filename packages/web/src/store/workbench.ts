// Estado de la interfaz de la mesa de trabajo: qué panel lateral está abierto, qué pestaña muestra
// el panel del proyecto, cómo se reparte el lienzo y qué nodo tiene que centrar. Va aparte de
// `flow.ts` porque la traza no sabe nada de la interfaz. Los anchos de los paneles los guarda
// react-resizable-panels.
import { Connection } from '@pulse/shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isLayoutMode, type LayoutMode } from '../features/canvas/layoutModes.js';
import { isDesktop } from '../platform.js';

export type SideView = 'scenarios' | 'executions' | 'resources' | 'connection';
/** De dónde sale lo que se pinta: los escenarios de ejemplo o LocalStack a través del backend. */
export type DataSource = 'simulation' | 'live';
const DATA_SOURCES: readonly DataSource[] = ['simulation', 'live'];
export type ProjectTab = 'detail' | 'files' | 'logs';

export interface WorkbenchState {
  dataSource: DataSource;
  /** El último LocalStack elegido en el panel Conexión. Sin elegir, manda el backend. */
  savedConnection: Connection | null;
  sideView: SideView;
  sideOpen: boolean;
  projectOpen: boolean;
  projectTab: ProjectTab;
  /** Forma de repartir los recursos en el lienzo. */
  layoutMode: LayoutMode;
  /** Nodo que el lienzo tiene que centrar; `focusSeq` cambia en cada petición. */
  focusNodeId: string | null;
  focusSeq: number;
  /** La pantalla de proyectos de la app de escritorio, en lugar de la mesa de trabajo. */
  homeOpen: boolean;
  /** El asistente de configuración del proyecto abierto (ADR 0014). */
  wizardOpen: boolean;
  /** El diálogo «Acerca de Pulse» de la app de escritorio (ADR 0017). */
  aboutOpen: boolean;
}

export interface WorkbenchActions {
  /** Como en VS Code: el icono de la vista abierta pliega el panel; otro icono cambia de vista. */
  toggleSideView: (view: SideView) => void;
  setDataSource: (source: DataSource) => void;
  setSavedConnection: (connection: Connection) => void;
  setSideOpen: (open: boolean) => void;
  setProjectOpen: (open: boolean) => void;
  setProjectTab: (tab: ProjectTab) => void;
  setLayoutMode: (mode: LayoutMode) => void;
  /** Al elegir un recurso se muestra su detalle (abriendo el panel si estaba plegado). */
  showDetail: () => void;
  focusNode: (id: string) => void;
  setHomeOpen: (open: boolean) => void;
  setWizardOpen: (open: boolean) => void;
  setAboutOpen: (open: boolean) => void;
}

export const INITIAL_WORKBENCH: WorkbenchState = {
  dataSource: 'simulation',
  savedConnection: null,
  sideView: 'scenarios',
  sideOpen: true,
  // Plegado hasta que se elige algo: el lienzo gana ancho y el panel se abre solo al elegir un
  // recurso o una fila de la ejecución. Si el usuario lo abre a mano, se guarda su elección.
  projectOpen: false,
  projectTab: 'detail',
  layoutMode: 'kind',
  focusNodeId: null,
  focusSeq: 0,
  homeOpen: false,
  wizardOpen: false,
  aboutOpen: false,
};

/** Vistas que pone cada fuente de datos: en vivo, los escenarios solo están si el proyecto los tiene. */
export type SourceView = Exclude<SideView, 'resources'>;

/**
 * La vista que se ve en el panel izquierdo. Se guarda la que eligió el usuario, pero si la fuente
 * de datos no la ofrece se ven los recursos, sin olvidar la elección.
 */
export function effectiveSideView(view: SideView, available: readonly SourceView[]): SideView {
  return view === 'resources' || available.includes(view) ? view : 'resources';
}

export function useEffectiveSideView(available: readonly SourceView[]): SideView {
  return useWorkbenchStore((s) => effectiveSideView(s.sideView, available));
}

/** Las transiciones, puras, para poder probarlas sin React ni almacenamiento. */
export const workbenchReducers = {
  toggleSideView: (s: WorkbenchState, view: SideView): Partial<WorkbenchState> =>
    s.sideOpen && s.sideView === view ? { sideOpen: false } : { sideView: view, sideOpen: true },
  showDetail: (): Partial<WorkbenchState> => ({ projectOpen: true, projectTab: 'detail' }),
  focusNode: (s: WorkbenchState, id: string): Partial<WorkbenchState> => ({
    focusNodeId: id,
    focusSeq: s.focusSeq + 1,
  }),
  /**
   * Lo guardado en localStorage puede venir de otra versión o estar tocado a mano: un valor que
   * no existe vuelve al de por defecto.
   */
  restore: (saved: unknown, current: WorkbenchState): WorkbenchState => {
    const merged = { ...current, ...(saved as Partial<WorkbenchState>) };
    return {
      ...merged,
      layoutMode: isLayoutMode(merged.layoutMode) ? merged.layoutMode : 'kind',
      dataSource: DATA_SOURCES.includes(merged.dataSource) ? merged.dataSource : 'simulation',
      savedConnection: Connection.safeParse(merged.savedConnection).data ?? null,
    };
  },
};

export const useWorkbenchStore = create<WorkbenchState & WorkbenchActions>()(
  persist(
    (set) => ({
      ...INITIAL_WORKBENCH,
      // En la app de escritorio se empieza eligiendo proyecto. No se guarda.
      homeOpen: isDesktop(),
      toggleSideView: (view) => set((s) => workbenchReducers.toggleSideView(s, view)),
      setDataSource: (dataSource) => set({ dataSource }),
      setSavedConnection: (savedConnection) => set({ savedConnection }),
      setSideOpen: (sideOpen) => set({ sideOpen }),
      setProjectOpen: (projectOpen) => set({ projectOpen }),
      setProjectTab: (projectTab) => set({ projectTab }),
      setLayoutMode: (layoutMode) => set({ layoutMode }),
      showDetail: () => set(workbenchReducers.showDetail()),
      focusNode: (id) => set((s) => workbenchReducers.focusNode(s, id)),
      setHomeOpen: (homeOpen) => set({ homeOpen }),
      setWizardOpen: (wizardOpen) => set({ wizardOpen }),
      setAboutOpen: (aboutOpen) => set({ aboutOpen }),
    }),
    {
      name: 'pulse-workbench',
      // Las preferencias de la interfaz; la petición de centrar un nodo no se guarda.
      partialize: (s) => ({
        dataSource: s.dataSource,
        savedConnection: s.savedConnection,
        sideView: s.sideView,
        sideOpen: s.sideOpen,
        projectOpen: s.projectOpen,
        projectTab: s.projectTab,
        layoutMode: s.layoutMode,
      }),
      merge: (saved, current) => ({
        ...current,
        ...workbenchReducers.restore(saved, current),
      }),
    },
  ),
);
