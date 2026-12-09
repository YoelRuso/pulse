import type { Graph } from '@pulse/shared';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useNodesState,
  useReactFlow,
  type AriaLabelConfig,
  type EdgeTypes,
  type NodeTypes,
  type FitViewOptions,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useFlowStore } from '../../store/flow.js';
import { touchedNodes } from '../../store/trace.js';
import { useWorkbenchStore } from '../../store/workbench.js';
import { DomainNode, type DomainNodeType } from './DomainNode.js';
import { findJumps, type Route } from './edgePath.js';
import { FlowEdge, type FlowEdgeType } from './FlowEdge.js';
import { FocusNode } from './FocusNode.js';
import { gridLayout, layoutGraph, type GroupBox } from './layout.js';
import type { LayoutMode } from './layoutModes.js';
import { LayoutPicker } from './LayoutPicker.js';
import { KIND_STYLES } from './nodeKinds.js';
import { ResourceNode, type ResourceNodeType } from './ResourceNode.js';

// Fuera del componente para que React Flow no los vea cambiar en cada render.
const nodeTypes: NodeTypes = { resource: ResourceNode, domain: DomainNode };
const edgeTypes: EdgeTypes = { flow: FlowEdge };

const ARIA_LABELS: Partial<AriaLabelConfig> = {
  'controls.ariaLabel': 'Controles del lienzo',
  'controls.zoomIn.ariaLabel': 'Acercar',
  'controls.zoomOut.ariaLabel': 'Alejar',
  'controls.fitView.ariaLabel': 'Ver todo',
  'controls.interactive.ariaLabel': 'Bloquear o desbloquear el lienzo',
  'minimap.ariaLabel': 'Minimapa',
};

type CanvasNode = ResourceNodeType | DomainNodeType;
type Padding = NonNullable<FitViewOptions['padding']>;

/** Color del minimapa para los recursos que no ha tocado el recorrido en curso. */
const MINIMAP_IDLE = '#3a424e';

/** Por debajo de este ancho el minimapa taparía casi todo el lienzo: no se pinta. */
const MINIMAP_MIN_WIDTH = 640;

/** Tamaño de un elemento, al día con lo que mida (el reproductor pasa a dos filas si no cabe). */
function useSize(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } {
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
  }, [ref]);
  return size;
}

function toNodes(
  graph: Graph,
  positions: Record<string, { x: number; y: number }>,
  groups: GroupBox[] = [],
): CanvasNode[] {
  // Las cajas van primero para quedar debajo de los recursos.
  const boxes = groups.map((g): DomainNodeType => ({
    id: g.id,
    type: 'domain',
    position: { x: g.x, y: g.y },
    width: g.width,
    height: g.height,
    data: { label: g.label, count: g.count },
    draggable: false,
    selectable: false,
    focusable: false,
    // Solo fondo: los clics pasan al lienzo (por ejemplo, para deseleccionar).
    style: { pointerEvents: 'none' },
  }));
  const resources = graph.nodes.map((n): ResourceNodeType => ({
    id: n.id,
    type: 'resource',
    position: positions[n.id] ?? n.position ?? { x: 0, y: 0 },
    // El dominio también se anuncia: en «Por dominio» la caja solo se ve.
    ariaLabel: `${KIND_STYLES[n.kind].name} ${n.label}${n.group ? `, dominio ${n.group}` : ''}`,
    data: {
      label: n.label,
      subtitle: n.subtitle,
      kind: n.kind,
      // La marca la pone quien conoce la cola: el descubrimiento (por su RedrivePolicy) o el
      // fixture. Adivinarla por el nombre fallaría con cualquier otra convención.
      dlq: n.dlq ?? false,
    },
  }));
  return [...boxes, ...resources];
}

/**
 * Encuadra el lienzo cuando se aplica otra forma de repartir. Si solo cambia el grafo (el modo en
 * vivo añade un recurso), el usuario conserva su zoom. Va dentro de <ReactFlow>.
 */
function FitOnLayout({ mode, padding }: { mode: LayoutMode | null; padding: Padding }) {
  const { fitView } = useReactFlow();
  const previous = useRef(mode);
  useEffect(() => {
    const changed = previous.current !== null && previous.current !== mode;
    previous.current = mode;
    // La primera vez ya encuadra la prop `fitView`.
    if (!changed) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Un fotograma después, cuando React Flow ya tiene las posiciones nuevas.
    const frame = requestAnimationFrame(() => {
      void fitView({ padding, duration: reduceMotion ? 0 : 300 });
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar la disposición
  }, [mode, fitView]);
  return null;
}

export function FlowCanvas({
  graph,
  dock,
  onDismiss,
}: {
  graph: Graph;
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
  const dockHeight = useSize(dockRef).height;
  const frameRef = useRef<HTMLDivElement>(null);
  const frameWidth = useSize(frameRef).width;
  const completed = useFlowStore((s) => s.completed);
  const inFlight = useFlowStore((s) => s.inFlight);
  // Con un recorrido en marcha, el minimapa enseña por dónde va y apaga el resto.
  const touched = useMemo(() => touchedNodes(completed, inFlight), [completed, inFlight]);
  // Al encuadrar, lo que tapa el reproductor no cuenta como sitio libre.
  const fitPadding = useMemo<Padding>(
    // En forma de objeto, un número son píxeles: la proporción va como porcentaje.
    () => ({ x: '6%', top: '6%', bottom: dockHeight ? `${dockHeight + 24}px` : '6%' }),
    [dockHeight],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>([]);
  const layoutMode = useWorkbenchStore((s) => s.layoutMode);
  // Forma de repartir que ya está en el lienzo (la elegida puede estar aún calculándose).
  const [appliedMode, setAppliedMode] = useState<LayoutMode | null>(null);
  // Rutas de ELK por id de conexión. Vacío si ELK falla: entonces se trazan en escalera.
  const [routes, setRoutes] = useState<Record<string, Route>>({});
  const edges = useMemo(() => {
    const jumps = findJumps(routes);
    return graph.edges.map((e): FlowEdgeType => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'flow',
      focusable: false,
      data: {
        route: routes[e.id],
        jumps: jumps[e.id] ?? [],
        configured: e.origin === 'configured',
      },
    }));
  }, [graph, routes]);
  const selectNode = useFlowStore((s) => s.selectNode);

  useEffect(() => {
    let cancelled = false;
    layoutGraph(graph, layoutMode).then(
      (layout) => {
        if (cancelled || !layout) return;
        setNodes(toNodes(graph, layout.positions, layout.groups));
        setRoutes(layout.routes);
        setAppliedMode(layoutMode);
      },
      (error: unknown) => {
        // Sin ELK el lienzo sigue siendo útil: una rejilla por columnas de tipo.
        console.error('No se pudo calcular la disposición', error);
        if (cancelled) return;
        setNodes(toNodes(graph, gridLayout(graph)));
        setRoutes({});
        setAppliedMode(layoutMode);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [graph, layoutMode, setNodes]);

  const canvas = (
    <ReactFlow<CanvasNode, FlowEdgeType>
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onNodeClick={(_, node) => {
        if (node.type === 'resource') selectNode(node.id);
      }}
      // Con teclado (Intro o Espacio sobre un nodo) React Flow selecciona sin hacer clic.
      onSelectionChange={({ nodes: selected }) => {
        const first = selected.find((n) => n.type === 'resource');
        if (first) selectNode(first.id);
      }}
      onPaneClick={() => {
        if (useFlowStore.getState().selectedNodeId !== null) selectNode(null);
        else onDismiss?.();
      }}
      nodesConnectable={false}
      deleteKeyCode={null}
      forceColorMode="dark"
      ariaLabelConfig={ARIA_LABELS}
      fitView
      fitViewOptions={{ padding: fitPadding }}
      minZoom={0.2}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} />
      <Controls showInteractive={false} />
      {frameWidth >= MINIMAP_MIN_WIDTH && (
        <MiniMap<CanvasNode>
          pannable
          zoomable
          className="pulse-minimap"
          nodeColor={(n) => {
            if (n.type !== 'resource') return 'transparent';
            return touched.size === 0 || touched.has(n.id)
              ? KIND_STYLES[n.data.kind].fg
              : MINIMAP_IDLE;
          }}
          nodeStrokeColor={(n) => (n.type === 'domain' ? '#5e6977' : 'transparent')}
          nodeBorderRadius={6}
        />
      )}
      <LayoutPicker />
      <FocusNode />
      <FitOnLayout mode={appliedMode} padding={fitPadding} />
    </ReactFlow>
  );

  return (
    <div
      ref={frameRef}
      className="relative h-full"
      style={{ '--canvas-dock': `${dockHeight}px` } as CSSProperties}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        if (useFlowStore.getState().selectedNodeId !== null) selectNode(null);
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
