// Lo que el usuario ha movido a mano en el lienzo, guardado en localStorage. Va por lienzo (cada
// proyecto o escenario tiene su clave) y por forma de repartir: mover algo en «Por dominio» no
// cambia «Por tipo». Lo nuevo que aparece sin posición guardada lo coloca ELK.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LayoutMode } from '../features/canvas/layoutModes.js';

export type SavedPositions = Record<string, { x: number; y: number }>;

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
  /** Guarda dónde han quedado estos recursos. */
  savePositions: (slot: string, positions: SavedPositions) => void;
  /** Olvida lo movido: vuelve la disposición automática. */
  reset: (slot: string) => void;
}

export const layoutSlot = (key: string, mode: LayoutMode) => `${key}|${mode}`;

/** Transiciones puras, para probarlas sin almacenamiento. */
export const canvasLayoutReducers = {
  save(saved: Record<string, SavedPositions>, slot: string, positions: SavedPositions) {
    const { [slot]: previous, ...rest } = saved;
    const merged = { ...rest, [slot]: { ...previous, ...positions } };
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
};

export const useCanvasLayoutStore = create<CanvasLayoutState>()(
  persist(
    (set) => ({
      saved: {},
      savePositions: (slot, positions) =>
        set((s) => ({ saved: canvasLayoutReducers.save(s.saved, slot, positions) })),
      reset: (slot) =>
        set((s) => {
          const { [slot]: _forgotten, ...rest } = s.saved;
          return { saved: rest };
        }),
    }),
    {
      name: 'pulse-canvas-layout',
      partialize: (s) => ({ saved: s.saved }),
      merge: (saved, current) => ({
        ...current,
        saved: canvasLayoutReducers.restore((saved as { saved?: unknown } | undefined)?.saved),
      }),
    },
  ),
);
