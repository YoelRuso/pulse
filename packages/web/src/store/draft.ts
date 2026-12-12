// Nodos y conexiones «borrador» dibujados a mano en el lienzo para diseñar nuevas piezas sobre
// una arquitectura real sin tocar LocalStack. Se guardan en localStorage por clave de lienzo
// (`layoutKey`) para que sobrevivan al recargar, siempre separados del grafo descubierto.
import type { NodeKind } from '@pulse/shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { KIND_STYLES } from '../features/canvas/nodeKinds.js';

export const DRAFT_NODE_PREFIX = 'draft:node/';
export const DRAFT_EDGE_PREFIX = 'draft:edge/';

export const isDraftNodeId = (id: string) => id.startsWith(DRAFT_NODE_PREFIX);
export const isDraftEdgeId = (id: string) => id.startsWith(DRAFT_EDGE_PREFIX);

export interface DraftNode {
  id: string;
  kind: NodeKind;
  label: string;
  subtitle?: string | undefined;
  position: { x: number; y: number };
}

export interface DraftEdge {
  id: string;
  source: string;
  target: string;
}

export interface CanvasDraft {
  nodes: DraftNode[];
  edges: DraftEdge[];
}

export const EMPTY_DRAFT: CanvasDraft = { nodes: [], edges: [] };

/** Lienzos con borrador que se recuerdan antes de olvidar el más antiguo. */
export const MAX_SAVED_DRAFTS = 30;

const VALID_KINDS = new Set<string>(Object.keys(KIND_STYLES));

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function readPoint(v: unknown): { x: number; y: number } | null {
  if (!isObject(v)) return null;
  const { x, y } = v;
  return typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)
    ? { x, y }
    : null;
}

function defaultLabel(kind: NodeKind, existing: readonly DraftNode[]): string {
  const base = KIND_STYLES[kind].name.toLowerCase().replace(/\s+/g, '-');
  const used = new Set(existing.map((n) => n.label));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const candidate = `${base}-${i}`;
    if (!used.has(candidate)) return candidate;
  }
}

function nextId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}${random}`;
}

function touchDraft(
  drafts: Record<string, CanvasDraft>,
  key: string,
  next: CanvasDraft,
): Record<string, CanvasDraft> {
  const { [key]: _old, ...rest } = drafts;
  if (next.nodes.length === 0 && next.edges.length === 0) return rest;
  const merged = { ...rest, [key]: next };
  const keys = Object.keys(merged);
  if (keys.length <= MAX_SAVED_DRAFTS) return merged;
  return Object.fromEntries(keys.slice(-MAX_SAVED_DRAFTS).map((k) => [k, merged[k]!]));
}

export const draftReducers = {
  restore(saved: unknown): Record<string, CanvasDraft> {
    if (!isObject(saved)) return {};
    const out: Record<string, CanvasDraft> = {};
    for (const [key, raw] of Object.entries(saved)) {
      if (!isObject(raw)) continue;
      const nodes: DraftNode[] = [];
      if (Array.isArray(raw.nodes)) {
        for (const item of raw.nodes) {
          if (!isObject(item)) continue;
          const { id, kind, label, subtitle, position } = item;
          const pos = readPoint(position);
          if (
            typeof id !== 'string' ||
            !isDraftNodeId(id) ||
            typeof kind !== 'string' ||
            !VALID_KINDS.has(kind) ||
            typeof label !== 'string' ||
            !pos
          ) {
            continue;
          }
          nodes.push({
            id,
            kind: kind as NodeKind,
            label,
            ...(typeof subtitle === 'string' && subtitle.length > 0 ? { subtitle } : {}),
            position: pos,
          });
        }
      }
      const edges: DraftEdge[] = [];
      if (Array.isArray(raw.edges)) {
        for (const item of raw.edges) {
          if (!isObject(item)) continue;
          const { id, source, target } = item;
          if (
            typeof id !== 'string' ||
            !isDraftEdgeId(id) ||
            typeof source !== 'string' ||
            typeof target !== 'string' ||
            source === target
          ) {
            continue;
          }
          edges.push({ id, source, target });
        }
      }
      if (nodes.length > 0 || edges.length > 0) out[key] = { nodes, edges };
    }
    return out;
  },
};

export interface DraftState {
  drafts: Record<string, CanvasDraft>;
  /** Clave del lienzo visible ahora, para que el inspector edite el borrador activo. */
  activeKey: string | null;
  /** Barra de herramientas abierta y puertos conectables para diseñar a mano. */
  draftMode: boolean;
  setActiveKey: (key: string | null) => void;
  setDraftMode: (open: boolean) => void;
  addNode: (key: string, kind: NodeKind, position: { x: number; y: number }) => DraftNode;
  updateNode: (
    key: string,
    id: string,
    patch: { label?: string; subtitle?: string | undefined; kind?: NodeKind },
  ) => void;
  moveNodes: (key: string, positions: Record<string, { x: number; y: number }>) => void;
  removeNode: (key: string, id: string) => void;
  addEdge: (key: string, source: string, target: string) => DraftEdge | null;
  removeEdge: (key: string, id: string) => void;
  clearDraft: (key: string) => void;
}

export const useDraftStore = create<DraftState>()(
  persist(
    (set, get) => ({
      drafts: {},
      activeKey: null,
      draftMode: false,
      setActiveKey: (activeKey) => set({ activeKey }),
      setDraftMode: (draftMode) => set({ draftMode }),
      addNode: (key, kind, position) => {
        const current = get().drafts[key] ?? EMPTY_DRAFT;
        const node: DraftNode = {
          id: nextId(DRAFT_NODE_PREFIX),
          kind,
          label: defaultLabel(kind, current.nodes),
          position: { x: Math.round(position.x), y: Math.round(position.y) },
        };
        set((s) => ({
          drafts: touchDraft(s.drafts, key, {
            nodes: [...(s.drafts[key]?.nodes ?? []), node],
            edges: s.drafts[key]?.edges ?? [],
          }),
        }));
        return node;
      },
      updateNode: (key, id, patch) =>
        set((s) => {
          const current = s.drafts[key];
          if (!current) return s;
          const nodes = current.nodes.map((n) => {
            if (n.id !== id) return n;
            const nextSubtitle = 'subtitle' in patch ? patch.subtitle : n.subtitle;
            return {
              ...n,
              ...(patch.label !== undefined ? { label: patch.label } : {}),
              ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
              ...(nextSubtitle !== undefined && nextSubtitle.length > 0
                ? { subtitle: nextSubtitle }
                : { subtitle: undefined }),
            };
          });
          return { drafts: touchDraft(s.drafts, key, { ...current, nodes }) };
        }),
      moveNodes: (key, positions) =>
        set((s) => {
          const current = s.drafts[key];
          if (!current) return s;
          let changed = false;
          const nodes = current.nodes.map((n) => {
            const p = positions[n.id];
            if (!p) return n;
            changed = true;
            return { ...n, position: { x: Math.round(p.x), y: Math.round(p.y) } };
          });
          return changed ? { drafts: touchDraft(s.drafts, key, { ...current, nodes }) } : s;
        }),
      removeNode: (key, id) =>
        set((s) => {
          const current = s.drafts[key];
          if (!current) return s;
          const nodes = current.nodes.filter((n) => n.id !== id);
          const edges = current.edges.filter((e) => e.source !== id && e.target !== id);
          return { drafts: touchDraft(s.drafts, key, { nodes, edges }) };
        }),
      addEdge: (key, source, target) => {
        if (source === target) return null;
        const current = get().drafts[key] ?? EMPTY_DRAFT;
        if (current.edges.some((e) => e.source === source && e.target === target)) return null;
        const edge: DraftEdge = { id: nextId(DRAFT_EDGE_PREFIX), source, target };
        set((s) => ({
          drafts: touchDraft(s.drafts, key, {
            nodes: s.drafts[key]?.nodes ?? [],
            edges: [...(s.drafts[key]?.edges ?? []), edge],
          }),
        }));
        return edge;
      },
      removeEdge: (key, id) =>
        set((s) => {
          const current = s.drafts[key];
          if (!current) return s;
          const edges = current.edges.filter((e) => e.id !== id);
          return { drafts: touchDraft(s.drafts, key, { ...current, edges }) };
        }),
      clearDraft: (key) =>
        set((s) => ({
          drafts: touchDraft(s.drafts, key, EMPTY_DRAFT),
        })),
    }),
    {
      name: 'pulse-draft',
      partialize: (s) => ({ drafts: s.drafts }),
      merge: (persisted, current) => {
        const raw = isObject(persisted) ? persisted : {};
        return {
          ...current,
          drafts: draftReducers.restore(raw.drafts),
        };
      },
    },
  ),
);

export const useCanvasDraft = (key: string | null): CanvasDraft =>
  useDraftStore((s) => (key ? (s.drafts[key] ?? EMPTY_DRAFT) : EMPTY_DRAFT));
