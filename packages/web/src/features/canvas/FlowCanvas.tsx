import { isExtraNodeId, type Graph } from '@pulse/shared';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type AriaLabelConfig,
  type EdgeTypes,
  type NodeTypes,
  type OnNodesChange,
  type FitViewOptions,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { layoutSlot, useCanvasLayoutStore, type SavedPositions } from '../../store/canvasLayout.js';
import { isDraftNodeId, useCanvasDraft, useDraftStore } from '../../store/draft.js';
import { neighborhoodOf, useFlowStore } from '../../store/flow.js';
import { eventLabels, eventNames } from './eventLabels.js';
import { BUS_GAP } from './eventLayout.js';
import { focusPath } from './focusPath.js';
import { touchedNodes } from '../../store/trace.js';
import { useWorkbenchStore } from '../../store/workbench.js';
import { BusFrame, BusItemNode, type BusFrameType, type BusItemType } from './BusFrame.js';
import type { OpenBus } from './busLayout.js';
import { BusNode, type BusNodeType } from './BusNode.js';
import { canvasRouting, DEFAULT_SIDES, type FixedRoutes } from './canvasRoutes.js';
import { handleId } from './Ports.js';
import {
  boxKinds,
  boxSummary,
  FOLDED_EDGE,
  foldedBoxes,
  foldGraph,
  outerBoxes,
} from './collapse.js';
import { DomainNode, type DomainNodeType } from './DomainNode.js';
import { DraftToolbar } from './DraftToolbar.js';
import { findJumps, type Route } from './edgePath.js';
import { ZONE_PADDING } from './eventLayout.js';
import { ArrowMarker, EventLegend } from './EventLegend.js';
import { BUS_ID } from './eventMap.js';
import { FlowEdge, type FlowEdgeType } from './FlowEdge.js';
import { FocusNode } from './FocusNode.js';
import { FoldedNode, type FoldedNodeType } from './FoldedNode.js';
import { marginOf, membersBounds, refitBoxes, type Margin } from './groupBoxes.js';
import {
  GROUP_LABEL_SPACE,
  gridLayout,
  layoutGraph,
  membership,
  SECTION_LABEL_SPACE,
  type GroupBox,
} from './layout.js';
import type { LayoutMode } from './layoutModes.js';
import { LayoutPicker } from './LayoutPicker.js';
import { FIT_MAX_ZOOM, FOLDED_OVERHANG, FOLDED_SIZE, KIND_STYLES } from './nodeKinds.js';
import { ResourceNode, type ResourceNodeType } from './ResourceNode.js';

// Fuera del componente para que React Flow no los vea cambiar en cada render.
const nodeTypes: NodeTypes = {
  resource: ResourceNode,
  domain: DomainNode,
  folded: FoldedNode,
  bus: BusNode,
  busframe: BusFrame,
  busitem: BusItemNode,
};
const edgeTypes: EdgeTypes = { flow: FlowEdge };

const ARIA_LABELS: Partial<AriaLabelConfig> = {
  'controls.ariaLabel': 'Controles del lienzo',
  'controls.zoomIn.ariaLabel': 'Acercar',
  'controls.zoomOut.ariaLabel': 'Alejar',
  'controls.fitView.ariaLabel': 'Ver todo',
  'controls.interactive.ariaLabel': 'Bloquear o desbloquear el lienzo',
  'minimap.ariaLabel': 'Minimapa',
};

type CanvasNode =
  ResourceNodeType | DomainNodeType | FoldedNodeType | BusNodeType | BusFrameType | BusItemType;

/** Un nodo que es un recurso del grafo: se elige y se resalta. */
const isResource = (n: { type?: string | undefined }) =>
  n.type === 'resource' || n.type === 'busitem';

/** Ninguna caja plegada. */
const NONE: ReadonlySet<string> = new Set();

/** Color del minimapa para los recursos que no ha tocado el recorrido en curso. */
const MINIMAP_IDLE = '#3a424e';

/** Por debajo de este ancho el minimapa taparía casi todo el lienzo: no se pinta. */
const MINIMAP_MIN_WIDTH = 640;

const minimapStrokeColor = (n: CanvasNode) =>
  n.type === 'domain' || n.type === 'busframe' ? '#5e6977' : 'transparent';

/**
 * Minimapa aislado en su propio componente: escucha el recorrido en marcha sin provocar que todo
 * `FlowCanvas` vuelva a renderizarse en cada salto.
 */
function TraceMiniMap() {
  const completed = useFlowStore((s) => s.completed);
  const inFlight = useFlowStore((s) => s.inFlight);
  // Con un recorrido en marcha, el minimapa enseña por dónde va y apaga el resto.
  const touched = useMemo(() => touchedNodes(completed, inFlight), [completed, inFlight]);
  const nodeColor = useCallback(
    (n: CanvasNode) => {
      if (n.type === 'folded' || n.type === 'bus') return '#8b95a3';
      if (n.type !== 'resource' && n.type !== 'busitem') return 'transparent';
      return touched.size === 0 || touched.has(n.id) ? KIND_STYLES[n.data.kind].fg : MINIMAP_IDLE;
    },
    [touched],
  );
  return (
    <MiniMap<CanvasNode>
      pannable
      zoomable
      className="pulse-minimap"
      nodeColor={nodeColor}
      nodeStrokeColor={minimapStrokeColor}
      nodeBorderRadius={6}
    />
  );
}

const NO_SIZE = { width: 0, height: 0 };

/**
 * Tamaño de un elemento, al día con lo que mida (el reproductor pasa a dos filas si no cabe). Con
 * `present` se dice si está en la página: en vivo, el reproductor aparece y desaparece.
 */
function useSize(
  ref: React.RefObject<HTMLElement | null>,
  present = true,
): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.borderBoxSize[0];
      setSize({ width: Math.ceil(box?.inlineSize ?? 0), height: Math.ceil(box?.blockSize ?? 0) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, present]);
  return present ? size : NO_SIZE;
}

/** Lo mínimo entre los recursos y el borde de una caja: el hueco del nombre arriba. */
const MIN_MARGIN: Margin = { top: GROUP_LABEL_SPACE, right: 20, bottom: 20, left: 20 };
/** Lo mismo para una subcaja de «Por servicio». */
const MIN_SECTION_MARGIN: Margin = { top: SECTION_LABEL_SPACE, right: 12, bottom: 12, left: 12 };

/**
 * Los nodos del lienzo. `saved` es lo que el usuario movió a mano: gana a lo que calculó ELK. Las
 * cajas guardan el margen que les dio ELK y se ajustan a sus recursos ya colocados.
 */
function toNodes(
  graph: Graph,
  positions: Record<string, { x: number; y: number }>,
  groups: GroupBox[] = [],
  saved: SavedPositions = {},
  members: ReadonlyMap<string, readonly string[]> = new Map(),
  folded: ReadonlySet<string> = NONE,
  onFold?: (box: string) => void,
  onUnfold?: (box: string) => void,
  bus?: OpenBus,
): CanvasNode[] {
  const membersOf = (box: string) =>
    graph.nodes
      .filter((n) => members.get(n.id)?.includes(box) && positions[n.id])
      .map((n) => positions[n.id]!);
  // En «Por eventos» cada recurso está donde su flecha al bus sale recta: no se arrastra.
  const locked = groups.some((g) => g.zone);
  const hidden = (id: string) => folded.has(members.get(id)?.[0] ?? '');
  // Las cajas plegadas son una tarjeta: se arrastran como un recurso y se despliegan con su botón o
  // doble clic (no al arrastrar ni al seleccionar).
  const cards = groups
    .filter((g) => g.folded && g.id !== BUS_ID)
    .map((g): FoldedNodeType => {
      const inside = graph.nodes.filter((n) => members.get(n.id)?.[0] === g.id);
      const kinds = boxKinds(inside);
      const summary = boxSummary(kinds);
      return {
        id: g.id,
        type: 'folded',
        position: saved[g.id] ?? { x: g.x, y: g.y },
        width: FOLDED_SIZE,
        height: FOLDED_SIZE,
        ariaLabel: `${g.label} plegado: ${summary}`,
        data: {
          label: g.label,
          note: g.note,
          kinds,
          summary,
          members: inside.map((n) => n.id),
          dlqs: inside.filter((n) => n.dlq).map((n) => n.id),
          onUnfold: onUnfold ? () => onUnfold(g.id) : undefined,
        },
      };
    });
  const buses = groups
    .filter((g) => g.id === BUS_ID && g.folded)
    .map((g): BusNodeType => {
      const inside = graph.nodes.filter((n) => members.get(n.id)?.[0] === g.id);
      const summary = boxSummary(boxKinds(inside));
      return {
        id: g.id,
        type: 'bus',
        position: { x: g.x, y: g.y },
        width: g.width,
        height: g.height,
        ariaLabel: `${g.label}: ${summary}`,
        draggable: false,
        selectable: false,
        data: {
          label: g.label,
          summary,
          topics: inside
            .filter((n) => n.kind !== 'queue')
            .map((n) => ({ id: n.id, label: n.label, kind: n.kind })),
          members: inside.map((n) => n.id),
          dlqs: inside.filter((n) => n.dlq).map((n) => n.id),
          width: g.width,
          height: g.height,
          onUnfold: onUnfold ? () => onUnfold(g.id) : undefined,
        },
      };
    });
  const frames = groups
    .filter((g) => g.id === BUS_ID && !g.folded)
    .map((g): BusFrameType => ({
      id: g.id,
      type: 'busframe',
      position: { x: g.x, y: g.y },
      width: g.width,
      height: g.height,
      ariaLabel: `${g.label} desplegado`,
      draggable: false,
      selectable: false,
      focusable: false,
      // Por debajo de las conexiones, que van pintadas sobre sus líneas.
      zIndex: -1,
      style: { pointerEvents: 'none' },
      data: {
        label: g.label,
        lanes: bus?.lanes ?? [],
        x: g.x,
        width: g.width,
        height: g.height,
        onFold: onFold ? () => onFold(g.id) : undefined,
      },
    }));
  const items = graph.nodes.flatMap((n): BusItemType[] => {
    const item = bus?.items[n.id];
    if (!item) return [];
    return [
      {
        id: n.id,
        type: 'busitem',
        position: { x: item.x, y: item.y },
        width: item.width,
        height: item.height,
        draggable: false,
        ariaLabel: `${KIND_STYLES[n.kind].name} ${n.label}${item.orphan ? ', sin lector conocido' : ''}`,
        data: { label: n.label, subtitle: n.subtitle, kind: n.kind, item },
      },
    ];
  });
  // Las cajas van primero para quedar debajo de los recursos.
  const boxes = groups
    .filter((g) => !g.folded && g.id !== BUS_ID)
    .map((g): DomainNodeType => ({
      id: g.id,
      type: 'domain',
      position: { x: g.x, y: g.y },
      width: g.width,
      height: g.height,
      data: {
        label: g.label,
        count: g.count,
        note: g.note,
        section: g.parent !== null,
        zone: g.zone,
        labelLeft: g.labelLeft,
        onFold: g.parent === null && !g.zone && onFold ? () => onFold(g.id) : undefined,
        margin: (() => {
          const min = g.zone ? ZONE_PADDING : g.parent === null ? MIN_MARGIN : MIN_SECTION_MARGIN;
          const bounds = membersBounds(membersOf(g.id));
          return bounds ? marginOf(g, bounds, min) : min;
        })(),
      },
      draggable: false,
      selectable: false,
      focusable: false,
      // Solo fondo: los clics pasan al lienzo (por ejemplo, para deseleccionar).
      style: { pointerEvents: 'none' },
    }));
  const resources = graph.nodes
    .filter((n) => !hidden(n.id) && !bus?.items[n.id])
    .map((n): ResourceNodeType => ({
      id: n.id,
      type: 'resource',
      position: saved[n.id] ?? positions[n.id] ?? n.position ?? { x: 0, y: 0 },
      ...(locked ? { draggable: false } : {}),
      // El dominio también se anuncia: en «Por dominio» la caja solo se ve.
      ariaLabel: `${KIND_STYLES[n.kind].name} ${n.label}${n.group ? `, dominio ${n.group}` : ''}`,
      data: {
        label: n.label,
        subtitle: n.subtitle,
        kind: n.kind,
        // La marca la pone quien conoce la cola: el descubrimiento (por su RedrivePolicy) o el
        // fixture. Adivinarla por el nombre fallaría con cualquier otra convención.
        dlq: n.dlq ?? false,
        // La URL de salud de un servicio propio llega en `resource` (ADR 0013).
        hasHealthUrl: isExtraNodeId(n.id) && n.resource !== undefined,
      },
    }));
  const nodes: CanvasNode[] = [...boxes, ...frames, ...buses, ...cards, ...items, ...resources];
  return groups.length > 0 ? refitBoxes(nodes, members) : nodes;
}

/** Dónde quedó el lienzo al encuadrarlo, `moving` mientras llega, o `null` si lo ha movido el usuario. */
type Fitted = Viewport | 'moving' | null;

const sameView = (a: Viewport, b: Viewport) =>
  Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.zoom - b.zoom) < 0.001;

/**
 * Los botones de zoom y el encuadre. Encuadra cuando se aplica otra forma de repartir, o se abre o se
 * cierra el bus, y también cuando el reproductor aparece, se va o cambia de alto, para que no tape
 * nada; esto último solo si el usuario no ha movido el lienzo. Si solo cambia el grafo (el modo en vivo
 * añade un recurso), conserva su zoom. Va dentro de <ReactFlow>.
 *
 * Con el lienzo oculto (detrás de un archivo abierto) no se encuadra: mide cero, el encuadre saldría
 * `NaN` y React Flow ya no se recupera. Lo que cambie entretanto se atiende al volver a verlo.
 */
function ViewControls({
  mode,
  dockHeight,
  waiting,
  options,
  fittedRef,
}: {
  mode: string | null;
  dockHeight: number;
  /** Se está arrastrando un recurso o no se ve el lienzo: el encuadre espera. */
  waiting: boolean;
  options: FitViewOptions;
  fittedRef: RefObject<Fitted>;
}) {
  const { fitView, getViewport } = useReactFlow();
  const last = useRef(0);
  const fit = (duration: number) => {
    const turn = ++last.current;
    fittedRef.current = 'moving';
    void fitView({ ...options, duration }).then((done) => {
      if (turn !== last.current || fittedRef.current !== 'moving') return;
      // A medias: lo ha cortado un movimiento del usuario (los botones de zoom, el minimapa).
      fittedRef.current = done ? getViewport() : null;
    });
  };

  const previous = useRef<{ mode: string | null; dockHeight: number }>({ mode: null, dockHeight });
  useEffect(() => {
    if (mode === null || waiting) return;
    const before = previous.current;
    if (before.mode === mode) {
      if (before.dockHeight === dockHeight) return;
      const at = fittedRef.current;
      if (at === null || (at !== 'moving' && !sameView(at, getViewport()))) {
        previous.current = { mode, dockHeight };
        return;
      }
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = before.mode === null || reduceMotion ? 0 : 300;
    // Hasta que se encuadre también cuenta: si el reproductor cambia entretanto, se vuelve a pedir.
    fittedRef.current = 'moving';
    // Un fotograma después, cuando React Flow ya tiene las posiciones nuevas.
    const frame = requestAnimationFrame(() => {
      // Aquí y no antes: si se cancela (el lienzo se oculta), sigue pendiente.
      previous.current = { mode, dockHeight };
      fit(duration);
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar la disposición o el reproductor
  }, [mode, dockHeight, waiting]);

  return <Controls showInteractive={false} fitViewOptions={options} onFitView={() => fit(0)} />;
}

export function FlowCanvas({
  graph,
  layoutKey,
  dock,
  onDismiss,
}: {
  graph: Graph;
  /**
   * Qué lienzo es (un proyecto, un escenario): lo que se mueve a mano se recuerda con esta clave y
   * la forma de repartir.
   */
  layoutKey: string;
  /**
   * Lo que flota sobre la parte baja del lienzo (el reproductor de la simulación). El minimapa y
   * los controles suben lo que mida para no quedar debajo.
   */
  dock?: ReactNode;
  /**
   * Quitar el recorrido que se ve. Se llama con Esc o con un clic en una zona vacía, si no hay un
   * recurso elegido (entonces el primer clic o Esc solo lo deselecciona).
   */
  onDismiss?: () => void;
}) {
  const dockRef = useRef<HTMLDivElement>(null);
  const dockHeight = useSize(dockRef, Boolean(dock)).height;
  const frameRef = useRef<HTMLDivElement>(null);
  const frameWidth = useSize(frameRef).width;
  const hidden = frameWidth === 0;
  // Al encuadrar, lo que tapan la barra de disposición y el reproductor no cuenta como sitio libre.
  // Abajo, además, el nombre de una caja plegada, que sobresale de su nodo.
  const fitViewOptions = useMemo<FitViewOptions>(
    () => ({
      // En forma de objeto, un número son píxeles: la proporción va como porcentaje.
      padding: {
        x: '6%',
        top: '76px',
        // El reproductor va separado del borde (`bottom-3`); 8 px más para que el nombre respire.
        bottom: `${(dockHeight ? dockHeight + 12 : 0) + FOLDED_OVERHANG + 8}px`,
      },
      maxZoom: FIT_MAX_ZOOM,
    }),
    [dockHeight],
  );
  const fittedRef = useRef<Fitted>(null);
  // `settled` congela las posiciones mientras se arrastra un nodo para no recalcular A* en cada
  // fotograma; al soltar se sincroniza y traza las rutas ortogonales definitivas de una sola vez.
  const [{ nodes, settled }, setCanvasNodes] = useState<{
    nodes: CanvasNode[];
    settled: CanvasNode[];
  }>({ nodes: [], settled: [] });
  const [draggingIds, setDraggingIds] = useState<ReadonlySet<string>>(NONE);
  // Posiciones temporales de nodos borrador mientras se arrastran (se guardan al soltar).
  const [draftDrag, setDraftDrag] = useState<Record<string, { x: number; y: number }>>({});
  const draft = useCanvasDraft(layoutKey);
  const draftMode = useDraftStore((s) => s.draftMode);
  const setActiveKey = useDraftStore((s) => s.setActiveKey);
  const moveDraftNodes = useDraftStore((s) => s.moveNodes);
  const addDraftEdge = useDraftStore((s) => s.addEdge);
  const removeDraftNode = useDraftStore((s) => s.removeNode);
  useEffect(() => {
    setActiveKey(layoutKey);
    return () => setActiveKey(null);
  }, [layoutKey, setActiveKey]);
  const draftNodes = useMemo<ResourceNodeType[]>(
    () =>
      draft.nodes.map((n) => ({
        id: n.id,
        type: 'resource',
        position: draftDrag[n.id] ?? n.position,
        ariaLabel: `Borrador ${KIND_STYLES[n.kind].name} ${n.label}`,
        data: {
          label: n.label,
          subtitle: n.subtitle,
          kind: n.kind,
          dlq: false,
          draft: true,
        },
      })),
    [draft.nodes, draftDrag],
  );
  const draftSettled = useMemo<ResourceNodeType[]>(
    () =>
      draft.nodes.map((n) => ({
        id: n.id,
        type: 'resource',
        position: n.position,
        ariaLabel: `Borrador ${KIND_STYLES[n.kind].name} ${n.label}`,
        data: {
          label: n.label,
          subtitle: n.subtitle,
          kind: n.kind,
          dlq: false,
          draft: true,
        },
      })),
    [draft.nodes],
  );
  const allNodes = useMemo<CanvasNode[]>(() => [...nodes, ...draftNodes], [nodes, draftNodes]);
  const allSettled = useMemo<CanvasNode[]>(
    () => [...settled, ...draftSettled],
    [settled, draftSettled],
  );
  const layoutMode = useWorkbenchStore((s) => s.layoutMode);
  const slot = layoutSlot(layoutKey, layoutMode);
  const moved = useCanvasLayoutStore((s) => slot in s.saved || slot in s.routes);
  const manualRoutes = useCanvasLayoutStore((s) => s.routes[slot]);
  // La conexión elegida con un clic: enseña sus asas para ajustarla.
  const [editingEdge, setEditingEdge] = useState<string | null>(null);
  const savePositions = useCanvasLayoutStore((s) => s.savePositions);
  const storedFolded = useCanvasLayoutStore((s) => s.folded[slot]);
  const setFolded = useCanvasLayoutStore((s) => s.setFolded);
  // Las cajas plegadas que se piden ahora; `appliedFolded`, las que ya están en el lienzo.
  const folded = useMemo(
    () => foldedBoxes(storedFolded, membership(graph, layoutMode), layoutMode),
    [storedFolded, graph, layoutMode],
  );
  const foldedKey = [...folded].sort().join('\n');
  const [appliedFolded, setAppliedFolded] = useState<ReadonlySet<string>>(NONE);
  const resetLayout = useCanvasLayoutStore((s) => s.reset);
  // Cambia con «Reordenar»: vuelve a pedir la disposición a ELK.
  const [relayout, setRelayout] = useState(0);
  // Forma de repartir que ya está en el lienzo (la elegida puede estar aún calculándose).
  const [appliedMode, setAppliedMode] = useState<LayoutMode | null>(null);
  // Las cajas de cada recurso en la forma que se ve; vacío en las formas sin cajas.
  const members = useMemo(() => membership(graph, appliedMode), [graph, appliedMode]);
  // Las cajas siguen a sus recursos mientras se arrastran.
  const onNodesChange = useCallback<OnNodesChange<CanvasNode>>(
    (changes) => {
      setCanvasNodes((prev) => {
        const next = refitBoxes(changes.applyTo(prev.nodes), members);
        const moving = next.some((n) => n.dragging);
        return { nodes: next, settled: moving ? prev.settled : next };
      });
      const currentDraft = useDraftStore.getState().drafts[layoutKey]?.nodes ?? [];
      if (currentDraft.length === 0) return;
      setDraftDrag((prev) => {
        const seed: CanvasNode[] = currentDraft.map((n) => ({
          id: n.id,
          type: 'resource',
          position: prev[n.id] ?? n.position,
          data: {
            label: n.label,
            subtitle: n.subtitle,
            kind: n.kind,
            dlq: false,
            draft: true,
          },
        }));
        const applied = changes.applyTo(seed);
        let changed = false;
        const next: Record<string, { x: number; y: number }> = { ...prev };
        for (let i = 0; i < applied.length; i++) {
          const a = applied[i]!;
          const b = seed[i]!;
          if (a.position.x !== b.position.x || a.position.y !== b.position.y) {
            next[a.id] = a.position;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [members, layoutKey],
  );
  // Rutas de ELK por id de conexión. Vacío si ELK falla: entonces las traza el trazador propio.
  const [elkRoutes, setRoutes] = useState<Record<string, Route>>({});
  // Las flechas del bus en «Por eventos», ya trazadas.
  const [fixedRoutes, setFixedRoutes] = useState<FixedRoutes | undefined>();
  const [openedBus, setOpenedBus] = useState<OpenBus | undefined>();
  const eventView = appliedMode === 'events';
  // Con los recursos donde están ahora: lo que se ha movido, y lo que cruza de un dominio a otro,
  // se traza rodeando recursos y cajas (`canvasRoutes.ts`).
  const view = useMemo(
    () => foldGraph(graph, members, appliedFolded),
    [graph, members, appliedFolded],
  );
  const allViewEdges = useMemo(
    () => [
      ...view.edges.map((e) => ({ ...e, draft: false as const })),
      // Si un extremo está dentro de una caja plegada o del bus, la conexión llega hasta ellos.
      ...draft.edges
        .map((e) => ({
          id: e.id,
          source: view.hidden.get(e.source) ?? e.source,
          target: view.hidden.get(e.target) ?? e.target,
          configured: false,
          keys: [] as string[],
          count: 1,
          draft: true as const,
        }))
        .filter((e) => e.source !== e.target),
    ],
    [view, draft.edges],
  );
  const routing = useMemo(() => {
    const { routes, sides, ends } = canvasRouting(
      allViewEdges,
      allSettled,
      elkRoutes,
      members.size > 0 ? members : null,
      manualRoutes,
      fixedRoutes,
    );
    const jumps = findJumps(routes);
    // Las líneas del bus no saltan al cruzarse: ahí lo que une es el punto.
    for (const id of Object.keys(fixedRoutes?.routes ?? {})) delete jumps[id];
    return { routes, sides, ends, jumps };
  }, [allViewEdges, allSettled, elkRoutes, members, manualRoutes, fixedRoutes]);
  // Los nombres de los eventos, en el hueco entre las zonas y el bus.
  const seenEvents = useFlowStore((s) => s.seenEvents);
  const labels = useMemo(() => {
    const bus = eventView ? allSettled.find((n) => n.id === BUS_ID) : undefined;
    if (!bus) return {};
    return eventLabels(
      view.edges,
      routing.routes,
      eventNames(graph, seenEvents),
      { y: bus.position.y, height: bus.height ?? 0 },
      BUS_GAP,
      new Set(Object.keys(openedBus?.items ?? {})),
    );
  }, [eventView, allSettled, view, routing, graph, seenEvents, openedBus]);
  const edges = useMemo(
    () =>
      allViewEdges.map((e): FlowEdgeType => {
        // Las conexiones del nodo que se arrastra pasan a escalera ligera hasta soltarlo.
        const moving = draggingIds.has(e.source) || draggingIds.has(e.target);
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: handleId('source', (routing.sides[e.id] ?? DEFAULT_SIDES).from),
          targetHandle: handleId('target', (routing.sides[e.id] ?? DEFAULT_SIDES).to),
          type: 'flow',
          focusable: false,
          data: {
            route: moving ? undefined : routing.routes[e.id],
            jumps: moving ? [] : (routing.jumps[e.id] ?? []),
            // Ahí la línea discontinua es la de un evento.
            configured: e.configured && !eventView,
            draft: e.draft,
            flow:
              !eventView || e.draft
                ? undefined
                : e.source === BUS_ID || e.target === BUS_ID || openedBus?.tints[e.id]
                  ? 'event'
                  : 'direct',
            tint: e.draft ? undefined : openedBus?.tints[e.id],
            exact: fixedRoutes?.routes[e.id] !== undefined,
            event: labels[e.id],
            // En «Por eventos» nada se mueve a mano: tampoco los tramos.
            editing: e.id === editingEdge && !eventView,
            slot,
            // Solo si junta varias o toca una caja plegada: si no, la conexión es la suya.
            keys: e.id.startsWith(FOLDED_EDGE) ? e.keys : undefined,
            count: e.count,
            ends: moving ? undefined : routing.ends[e.id],
          },
        };
      }),
    [
      allViewEdges,
      routing,
      draggingIds,
      editingEdge,
      slot,
      eventView,
      openedBus,
      fixedRoutes,
      labels,
    ],
  );
  const unfold = useCallback(
    (box: string) => {
      if (folded.has(box))
        setFolded(
          slot,
          [...folded].filter((b) => b !== box),
        );
    },
    [folded, setFolded, slot],
  );
  const fold = useCallback(
    (box: string) => {
      if (!folded.has(box)) setFolded(slot, [...folded, box]);
    },
    [folded, setFolded, slot],
  );
  // Si se elige un recurso que está dentro de una caja plegada (en la lista o en la ejecución),
  // su caja se despliega para enseñarlo.
  const selectedId = useFlowStore((s) => s.selectedNodeId);
  const setFocus = useFlowStore((s) => s.setFocus);
  // Recurso(s) bajo el ratón: en una tarjeta plegada son todos los recursos de dentro.
  const [hoveredIds, setHoveredIds] = useState<readonly string[] | null>(null);
  const focusGraph = useMemo<Graph>(
    () =>
      draft.nodes.length === 0 && draft.edges.length === 0
        ? graph
        : {
            nodes: [
              ...graph.nodes,
              ...draft.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.label })),
            ],
            edges: [
              ...graph.edges,
              ...draft.edges.map((e) => ({
                id: e.id,
                source: e.source,
                target: e.target,
                origin: 'configured' as const,
              })),
            ],
          },
    [graph, draft.nodes, draft.edges],
  );
  useEffect(() => {
    const target = hoveredIds ?? (selectedId ? [selectedId] : null);
    // En «Por eventos», el vecino es un tópico o una cola: se sigue hasta el siguiente servicio.
    const pathOf = eventView ? focusPath : neighborhoodOf;
    setFocus(target ? pathOf(focusGraph, target) : null);
  }, [eventView, focusGraph, hoveredIds, selectedId, setFocus]);
  useEffect(() => () => setFocus(null), [setFocus]);
  useEffect(() => {
    const box = selectedId === null ? undefined : view.hidden.get(selectedId);
    // El bus no: ya marca dentro lo elegido, y abrirlo cambia el mapa entero.
    if (box && box !== BUS_ID) unfold(box);
  }, [selectedId, view, unfold]);
  const selectNode = useFlowStore((s) => s.selectNode);
  // Los botones «Plegar» y «Desplegar» de cada caja: con la lista de ahora, sin volver a repartir.
  const foldRef = useRef(fold);
  const unfoldRef = useRef(unfold);
  useEffect(() => {
    foldRef.current = fold;
    unfoldRef.current = unfold;
  }, [fold, unfold]);

  useEffect(() => {
    let cancelled = false;
    // Se lee al repartir, no se escucha: guardar un arrastre no tiene que volver a repartir.
    const saved = useCanvasLayoutStore.getState().saved[layoutSlot(layoutKey, layoutMode)];
    const folding = new Set(foldedKey ? foldedKey.split('\n') : []);
    layoutGraph(graph, layoutMode, folding).then(
      (layout) => {
        if (cancelled || !layout) return;
        const next = toNodes(
          graph,
          layout.positions,
          layout.groups,
          saved,
          membership(graph, layoutMode),
          folding,
          (box) => foldRef.current(box),
          (box) => unfoldRef.current(box),
          layout.bus,
        );
        setCanvasNodes({ nodes: next, settled: next });
        setRoutes(layout.routes);
        setFixedRoutes(layout.fixed);
        setOpenedBus(layout.bus);
        setAppliedMode(layoutMode);
        setAppliedFolded(folding);
      },
      (error: unknown) => {
        // Sin ELK el lienzo sigue siendo útil: una rejilla por columnas de tipo.
        console.error('No se pudo calcular la disposición', error);
        if (cancelled) return;
        const next = toNodes(graph, gridLayout(graph), [], saved);
        setCanvasNodes({ nodes: next, settled: next });
        setRoutes({});
        setFixedRoutes(undefined);
        setOpenedBus(undefined);
        setAppliedMode(layoutMode);
        setAppliedFolded(NONE);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [graph, layoutMode, layoutKey, relayout, foldedKey]);

  // Las cajas de «Por eventos» son zonas: no se pliegan. El bus tiene su propio botón.
  const foldable = members.size > 0 && !eventView;

  const canvas = (
    <ReactFlow<CanvasNode, FlowEdgeType>
      nodes={allNodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onNodeDragStart={(_event, _node, dragged) => {
        setDraggingIds(new Set(dragged.map((n) => n.id)));
      }}
      // Lo movido a mano se recuerda para este lienzo y esta forma de repartir.
      onNodeDragStop={(_event, _node, dragged) => {
        setDraggingIds(NONE);
        setCanvasNodes((prev) =>
          prev.settled === prev.nodes ? prev : { ...prev, settled: prev.nodes },
        );
        const draggedDraft = dragged.filter((n) => isDraftNodeId(n.id));
        if (draggedDraft.length > 0) {
          moveDraftNodes(
            layoutKey,
            Object.fromEntries(draggedDraft.map((n) => [n.id, n.position])),
          );
          setDraftDrag({});
        }
        const resources = dragged.filter(
          (n) => !isDraftNodeId(n.id) && (n.type === 'resource' || n.type === 'folded'),
        );
        if (resources.length === 0) return;
        savePositions(slot, Object.fromEntries(resources.map((n) => [n.id, n.position])));
      }}
      onConnect={(connection) => {
        if (!draftMode || !connection.source || !connection.target) return;
        addDraftEdge(layoutKey, connection.source, connection.target);
      }}
      onNodeClick={(_, node) => {
        setEditingEdge(null);
        if (isResource(node)) selectNode(node.id);
      }}
      onNodeDoubleClick={(_, node) => {
        if (node.type === 'folded') unfold(node.id);
      }}
      onNodeMouseEnter={(_, node) => {
        if (isResource(node)) setHoveredIds([node.id]);
        else if (node.type === 'folded') setHoveredIds(node.data.members);
      }}
      onNodeMouseLeave={() => setHoveredIds(null)}
      onEdgeClick={(_, edge) => setEditingEdge(edge.id)}
      // Con teclado (Intro o Espacio sobre un nodo) React Flow selecciona sin hacer clic.
      onSelectionChange={({ nodes: selected }) => {
        const first = selected.find(isResource);
        if (first) selectNode(first.id);
      }}
      onPaneClick={() => {
        if (editingEdge !== null) setEditingEdge(null);
        else if (useFlowStore.getState().selectedNodeId !== null) selectNode(null);
        else onDismiss?.();
      }}
      nodesConnectable={draftMode}
      deleteKeyCode={null}
      forceColorMode="dark"
      ariaLabelConfig={ARIA_LABELS}
      fitView
      fitViewOptions={fitViewOptions}
      minZoom={0.1}
      // Sin evento, el movimiento es del propio encuadre.
      onMoveStart={(event) => {
        if (event) fittedRef.current = null;
      }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} />
      {frameWidth >= MINIMAP_MIN_WIDTH && <TraceMiniMap />}
      <LayoutPicker
        onFoldAll={foldable ? () => setFolded(slot, outerBoxes(members)) : undefined}
        onUnfoldAll={foldable ? () => setFolded(slot, []) : undefined}
        onReset={
          moved
            ? () => {
                resetLayout(slot);
                setRelayout((n) => n + 1);
              }
            : undefined
        }
      />
      <DraftToolbar layoutKey={layoutKey} frameRef={frameRef} />
      <FocusNode hidden={hidden} />
      {eventView && <ArrowMarker />}
      {eventView && frameWidth >= MINIMAP_MIN_WIDTH && (
        <EventLegend open={openedBus !== undefined} />
      )}
      <ViewControls
        mode={appliedMode && `${appliedMode}${openedBus ? '+bus' : ''}`}
        dockHeight={dockHeight}
        waiting={draggingIds.size > 0 || hidden}
        options={fitViewOptions}
        fittedRef={fittedRef}
      />
    </ReactFlow>
  );

  return (
    <div
      ref={frameRef}
      className="relative h-full"
      style={{ '--canvas-dock': `${dockHeight}px` } as CSSProperties}
      onKeyDown={(e) => {
        if (e.defaultPrevented) return;
        const target = e.target as HTMLElement | null;
        const inField =
          target?.tagName === 'INPUT' ||
          target?.tagName === 'TEXTAREA' ||
          target?.tagName === 'SELECT';
        if ((e.key === 'Delete' || e.key === 'Backspace') && !inField) {
          const current = useFlowStore.getState().selectedNodeId;
          if (current && isDraftNodeId(current)) {
            removeDraftNode(layoutKey, current);
            selectNode(null);
            e.preventDefault();
          }
          return;
        }
        if (e.key !== 'Escape') return;
        if (editingEdge !== null) setEditingEdge(null);
        else if (useFlowStore.getState().selectedNodeId !== null) selectNode(null);
        else if (onDismiss) onDismiss();
        else return;
        e.preventDefault();
      }}
    >
      {nodes.length === 0 ? (
        <div className="grid h-full place-items-center text-sm text-muted" role="status">
          Colocando los recursos…
        </div>
      ) : (
        canvas
      )}
      {dock && (
        <div
          ref={dockRef}
          // Lo que no ocupa el contenido sigue siendo lienzo: se puede hacer clic a través.
          className="pointer-events-none absolute inset-x-3 bottom-3 z-10 mx-auto max-w-4xl [&>*]:pointer-events-auto"
        >
          {dock}
        </div>
      )}
    </div>
  );
}
