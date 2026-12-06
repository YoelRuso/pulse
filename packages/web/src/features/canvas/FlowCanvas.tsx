import type { Graph } from '@pulse/shared';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useNodesState,
  type AriaLabelConfig,
  type EdgeTypes,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useState } from 'react';
import { useFlowStore } from '../../store/flow.js';
import { findJumps, type Route } from './edgePath.js';
import { FlowEdge, type FlowEdgeType } from './FlowEdge.js';
import { FocusNode } from './FocusNode.js';
import { gridLayout, layoutGraph } from './layout.js';
import { KIND_STYLES } from './nodeKinds.js';
import { ResourceNode, type ResourceNodeType } from './ResourceNode.js';

// Fuera del componente para que React Flow no los vea cambiar en cada render.
const nodeTypes: NodeTypes = { resource: ResourceNode };
const edgeTypes: EdgeTypes = { flow: FlowEdge };

const ARIA_LABELS: Partial<AriaLabelConfig> = {
  'controls.ariaLabel': 'Controles del lienzo',
  'controls.zoomIn.ariaLabel': 'Acercar',
  'controls.zoomOut.ariaLabel': 'Alejar',
  'controls.fitView.ariaLabel': 'Ver todo',
  'controls.interactive.ariaLabel': 'Bloquear o desbloquear el lienzo',
  'minimap.ariaLabel': 'Minimapa',
};

function toNodes(graph: Graph, positions: Record<string, { x: number; y: number }>) {
  return graph.nodes.map((n): ResourceNodeType => ({
    id: n.id,
    type: 'resource',
    position: positions[n.id] ?? n.position ?? { x: 0, y: 0 },
    ariaLabel: `${KIND_STYLES[n.kind].name} ${n.label}`,
    data: {
      label: n.label,
      subtitle: n.subtitle,
      kind: n.kind,
      dlq: /dlq/i.test(n.label),
    },
  }));
}

export function FlowCanvas({ graph }: { graph: Graph }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<ResourceNodeType>([]);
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
    layoutGraph(graph).then(
      (layout) => {
        if (cancelled || !layout) return;
        setNodes(toNodes(graph, layout.positions));
        setRoutes(layout.routes);
      },
      (error: unknown) => {
        // Sin ELK el lienzo sigue siendo útil: una rejilla por columnas de tipo.
        console.error('No se pudo calcular la disposición', error);
        if (cancelled) return;
        setNodes(toNodes(graph, gridLayout(graph)));
        setRoutes({});
      },
    );
    return () => {
      cancelled = true;
    };
  }, [graph, setNodes]);

  if (nodes.length === 0) {
    return (
      <div className="grid h-full place-items-center text-sm text-muted" role="status">
        Colocando los recursos…
      </div>
    );
  }

  return (
    <ReactFlow<ResourceNodeType, FlowEdgeType>
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onNodeClick={(_, node) => selectNode(node.id)}
      // Con teclado (Intro o Espacio sobre un nodo) React Flow selecciona sin hacer clic.
      onSelectionChange={({ nodes: selected }) => {
        const first = selected[0];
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
      <MiniMap<ResourceNodeType>
        pannable
        zoomable
        nodeColor={(n) => KIND_STYLES[n.data.kind].fg}
        nodeBorderRadius={6}
      />
      <FocusNode />
    </ReactFlow>
  );
}
