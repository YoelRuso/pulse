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
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFlowStore } from '../../store/flow.js';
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
    data: { label: g.label },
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
function FitOnLayout({ mode }: { mode: LayoutMode | null }) {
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
      void fitView({ padding: 0.08, duration: reduceMotion ? 0 : 300 });
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, fitView]);
  return null;
}

export function FlowCanvas({ graph }: { graph: Graph }) {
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
      data: { route: routes[e.id], jumps: jumps[e.id] ?? [] },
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

  if (nodes.length === 0) {
    return (
      <div className="grid h-full place-items-center text-sm text-muted" role="status">
        Colocando los recursos…
      </div>
    );
  }

  return (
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
      onPaneClick={() => selectNode(null)}
      nodesConnectable={false}
      deleteKeyCode={null}
      forceColorMode="dark"
      ariaLabelConfig={ARIA_LABELS}
      fitView
      fitViewOptions={{ padding: 0.08 }}
      minZoom={0.2}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} />
      <Controls showInteractive={false} />
      <MiniMap<CanvasNode>
        pannable
        zoomable
        nodeColor={(n) => (n.type === 'resource' ? KIND_STYLES[n.data.kind].fg : 'transparent')}
        nodeStrokeColor={(n) => (n.type === 'domain' ? '#5e6977' : 'transparent')}
        nodeBorderRadius={6}
      />
      <LayoutPicker />
      <FocusNode />
      <FitOnLayout mode={appliedMode} />
    </ReactFlow>
  );
}
