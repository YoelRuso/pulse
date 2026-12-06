// Estado de la interfaz de la mesa de trabajo: qué panel lateral está abierto, qué pestaña muestra
// el panel del proyecto, cómo se reparte el lienzo y qué nodo tiene que centrar. Va aparte de
// `flow.ts` porque la traza no sabe nada de la interfaz. Los anchos de los paneles los guarda
// react-resizable-panels.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isLayoutMode, type LayoutMode } from '../features/canvas/layoutModes.js';

export type SideView = 'scenarios' | 'resources';
export type ProjectTab = 'detail' | 'files' | 'logs';

export interface WorkbenchState {
  sideView: SideView;
  sideOpen: boolean;
  projectOpen: boolean;
  projectTab: ProjectTab;
  /** Forma de repartir los recursos en el lienzo. */
  layoutMode: LayoutMode;
  /** Nodo que el lienzo tiene que centrar; `focusSeq` cambia en cada petición. */
  focusNodeId: string | null;
  focusSeq: number;
}

export interface WorkbenchActions {
  /** Como en VS Code: el icono de la vista abierta pliega el panel; otro icono cambia de vista. */
  toggleSideView: (view: SideView) => void;
  setSideOpen: (open: boolean) => void;
  setProjectOpen: (open: boolean) => void;
  setProjectTab: (tab: ProjectTab) => void;
  setLayoutMode: (mode: LayoutMode) => void;
  /** Al elegir un recurso se muestra su detalle (abriendo el panel si estaba plegado). */
  showDetail: () => void;
  focusNode: (id: string) => void;
}

export const INITIAL_WORKBENCH: WorkbenchState = {
  sideView: 'scenarios',
  sideOpen: true,
  projectOpen: true,
  projectTab: 'detail',
  layoutMode: 'kind',
  focusNodeId: null,
  focusSeq: 0,
};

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
   * Lo guardado en localStorage puede venir de otra versión o estar tocado a mano: una forma de
   * repartir que no existe vuelve a la de por defecto.
   */
  restore: (saved: unknown, current: WorkbenchState): WorkbenchState => {
    const merged = { ...current, ...(saved as Partial<WorkbenchState>) };
    return isLayoutMode(merged.layoutMode) ? merged : { ...merged, layoutMode: 'kind' };
  },
};

export const useWorkbenchStore = create<WorkbenchState & WorkbenchActions>()(
  persist(
    (set) => ({
      ...INITIAL_WORKBENCH,
      toggleSideView: (view) => set((s) => workbenchReducers.toggleSideView(s, view)),
      setSideOpen: (sideOpen) => set({ sideOpen }),
      setProjectOpen: (projectOpen) => set({ projectOpen }),
      setProjectTab: (projectTab) => set({ projectTab }),
      setLayoutMode: (layoutMode) => set({ layoutMode }),
      showDetail: () => set(workbenchReducers.showDetail()),
      focusNode: (id) => set((s) => workbenchReducers.focusNode(s, id)),
    }),
    {
      name: 'pulse-workbench',
      // Las preferencias de la interfaz; la petición de centrar un nodo no se guarda.
      partialize: (s) => ({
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
