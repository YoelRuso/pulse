// Lo que el usuario ha movido a mano en el lienzo (recursos y tramos de conexiones), guardado en
// localStorage. Va por lienzo (cada
// proyecto o escenario tiene su clave) y por forma de repartir: mover algo en «Por dominio» no
// cambia «Por tipo». Lo nuevo que aparece sin posición guardada lo coloca ELK.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Route } from '../features/canvas/edgePath.js';
import type { LayoutMode } from '../features/canvas/layoutModes.js';

export type SavedPositions = Record<string, { x: number; y: number }>;
/** Rutas que el usuario ha ajustado, por id de conexión. */
export type SavedRoutes = Record<string, Route>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Un punto con coordenadas de verdad: lo demás se descarta. */
function readPoint(v: unknown): { x: number; y: number } | null {
  if (!isObject(v)) return null;
  const { x, y } = v;
  return typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)
    ? { x, y }
    : null;
}

/** Lienzos que se recuerdan: al pasar de aquí se olvida el que lleva más tiempo sin tocarse. */
export const MAX_SAVED_LAYOUTS = 30;

export interface CanvasLayoutState {
  /** Por `layoutSlot(clave, modo)`, en orden de último uso: el último es el más reciente. */
  saved: Record<string, SavedPositions>;
  /** Igual que `saved`, para las conexiones ajustadas a mano. */
  routes: Record<string, SavedRoutes>;
  /** Las cajas plegadas de cada lienzo y forma. Sin entrada, las de por defecto (`collapse.ts`). */
  folded: Record<string, string[]>;
  /** Deja plegadas justo estas cajas. */
  setFolded: (slot: string, boxes: readonly string[]) => void;
  /** Guarda dónde han quedado estos recursos. */
  savePositions: (slot: string, positions: SavedPositions) => void;
  /** Guarda la ruta que el usuario le ha dado a una conexión. */
  saveRoute: (slot: string, edgeId: string, route: Route) => void;
  /** Vuelve a trazar sola una conexión. */
  resetRoute: (slot: string, edgeId: string) => void;
  /** Olvida lo movido y lo ajustado: vuelve la disposición automática. */
  reset: (slot: string) => void;
}

export const layoutSlot = (key: string, mode: LayoutMode) => `${key}|${mode}`;

/** Transiciones puras, para probarlas sin almacenamiento. */
export const canvasLayoutReducers = {
  save<T>(saved: Record<string, Record<string, T>>, slot: string, entries: Record<string, T>) {
    const { [slot]: previous, ...rest } = saved;
    const merged = { ...rest, [slot]: { ...previous, ...entries } };
    const slots = Object.keys(merged);
    if (slots.length <= MAX_SAVED_LAYOUTS) return merged;
    return Object.fromEntries(slots.slice(-MAX_SAVED_LAYOUTS).map((s) => [s, merged[s]!]));
  },
  /** Lo guardado puede venir de otra versión o estar tocado a mano: lo que no vale se descarta. */
  restore(saved: unknown): Record<string, SavedPositions> {
    if (!isObject(saved)) return {};
    const out: Record<string, SavedPositions> = {};
    for (const [slot, positions] of Object.entries(saved)) {
      if (!isObject(positions)) continue;
      const valid: SavedPositions = {};
      for (const [id, point] of Object.entries(positions)) {
        const p = readPoint(point);
        if (p) valid[id] = p;
      }
      out[slot] = valid;
    }
    return out;
  },
  restoreFolded(saved: unknown): Record<string, string[]> {
    if (!isObject(saved)) return {};
    const out: Record<string, string[]> = {};
    for (const [slot, boxes] of Object.entries(saved)) {
      if (Array.isArray(boxes)) out[slot] = boxes.filter((b): b is string => typeof b === 'string');
    }
    return out;
  },
  restoreRoutes(saved: unknown): Record<string, SavedRoutes> {
    if (!isObject(saved)) return {};
    const out: Record<string, SavedRoutes> = {};
    for (const [slot, routes] of Object.entries(saved)) {
      if (!isObject(routes)) continue;
      const valid: SavedRoutes = {};
      for (const [id, route] of Object.entries(routes)) {
        if (!Array.isArray(route) || route.length < 2) continue;
        const points = route.map(readPoint);
        if (points.every((p) => p !== null)) valid[id] = points;
      }
      out[slot] = valid;
    }
    return out;
  },
};

const without = <T>(map: Record<string, T>, key: string): Record<string, T> => {
  const { [key]: _gone, ...rest } = map;
  return rest;
};

export const useCanvasLayoutStore = create<CanvasLayoutState>()(
  persist(
    (set) => ({
      saved: {},
      routes: {},
      folded: {},
      setFolded: (slot, boxes) =>
        set((s) => {
          const { [slot]: _old, ...rest } = s.folded;
          const merged = { ...rest, [slot]: [...boxes] };
          const slots = Object.keys(merged);
          return {
            folded:
              slots.length <= MAX_SAVED_LAYOUTS
                ? merged
                : Object.fromEntries(slots.slice(-MAX_SAVED_LAYOUTS).map((k) => [k, merged[k]!])),
          };
        }),
      savePositions: (slot, positions) =>
        set((s) => ({ saved: canvasLayoutReducers.save(s.saved, slot, positions) })),
      saveRoute: (slot, edgeId, route) =>
        set((s) => ({ routes: canvasLayoutReducers.save(s.routes, slot, { [edgeId]: route }) })),
      resetRoute: (slot, edgeId) =>
        set((s) => {
          const left = without(s.routes[slot] ?? {}, edgeId);
          return {
            routes:
              Object.keys(left).length > 0
                ? { ...s.routes, [slot]: left }
                : without(s.routes, slot),
          };
        }),
      reset: (slot) =>
        set((s) => ({ saved: without(s.saved, slot), routes: without(s.routes, slot) })),
    }),
    {
      name: 'pulse-canvas-layout',
      partialize: (s) => ({ saved: s.saved, routes: s.routes, folded: s.folded }),
      merge: (saved, current) => {
        const stored = saved as { saved?: unknown; routes?: unknown; folded?: unknown } | undefined;
        return {
          ...current,
          saved: canvasLayoutReducers.restore(stored?.saved),
          routes: canvasLayoutReducers.restoreRoutes(stored?.routes),
          folded: canvasLayoutReducers.restoreFolded(stored?.folded),
        };
      },
    },
  ),
);
