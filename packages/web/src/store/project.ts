// Estado del proyecto abierto en la ventana: su nombre, las carpetas desplegadas del árbol y los
// archivos abiertos en pestañas centrales. No se guarda: el proceso principal recuerda el proyecto.
import { create } from 'zustand';

export const CANVAS_TAB = 'canvas';
export const MAX_FILE_TABS = 10;

export interface ProjectState {
  name: string | null;
  expanded: ReadonlySet<string>;
  /** Rutas relativas de los archivos abiertos, en orden de apertura. */
  openFiles: readonly string[];
  /** `CANVAS_TAB` o la ruta del archivo visible. */
  activeTab: string;
  /** Cambia con «Recargar»: el árbol y los archivos abiertos se vuelven a leer. */
  revision: number;
}

/** Transiciones puras de las pestañas, para probarlas sin React. */
export const tabReducers = {
  openFile(s: ProjectState, file: string): Partial<ProjectState> {
    if (s.openFiles.includes(file)) return { activeTab: file };
    const openFiles = [...s.openFiles, file];
    // Con demasiadas pestañas se cierra la más antigua.
    return { openFiles: openFiles.slice(-MAX_FILE_TABS), activeTab: file };
  },

  closeFile(s: ProjectState, file: string): Partial<ProjectState> {
    const index = s.openFiles.indexOf(file);
    if (index === -1) return {};
    const openFiles = s.openFiles.filter((f) => f !== file);
    if (s.activeTab !== file) return { openFiles };
    // Al cerrar la activa se pasa a la vecina; sin más archivos, al lienzo.
    const neighbour = openFiles[Math.min(index, openFiles.length - 1)] ?? CANVAS_TAB;
    return { openFiles, activeTab: neighbour };
  },

  toggleDir(s: ProjectState, dir: string): Partial<ProjectState> {
    const expanded = new Set(s.expanded);
    if (expanded.has(dir)) expanded.delete(dir);
    else expanded.add(dir);
    return { expanded };
  },
};

export const INITIAL_PROJECT: ProjectState = {
  name: null,
  expanded: new Set(),
  openFiles: [],
  activeTab: CANVAS_TAB,
  revision: 0,
};

interface ProjectActions {
  setProject: (name: string | null) => void;
  openFile: (file: string) => void;
  closeFile: (file: string) => void;
  setActiveTab: (tab: string) => void;
  toggleDir: (dir: string) => void;
  setExpanded: (dir: string, open: boolean) => void;
  reload: () => void;
}

export const useProjectStore = create<ProjectState & ProjectActions>()((set) => ({
  ...INITIAL_PROJECT,
  // Cambiar de proyecto cierra los archivos del anterior; el mismo proyecto no cambia nada.
  setProject: (name) =>
    set((s) => (s.name === name ? {} : { ...INITIAL_PROJECT, expanded: new Set(), name })),
  openFile: (file) => set((s) => tabReducers.openFile(s, file)),
  closeFile: (file) => set((s) => tabReducers.closeFile(s, file)),
  setActiveTab: (activeTab) => set({ activeTab }),
  toggleDir: (dir) => set((s) => tabReducers.toggleDir(s, dir)),
  setExpanded: (dir, open) =>
    set((s) => (s.expanded.has(dir) === open ? {} : tabReducers.toggleDir(s, dir))),
  reload: () => set((s) => ({ revision: s.revision + 1 })),
}));
