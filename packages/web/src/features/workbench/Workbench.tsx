// Disposición de la mesa de trabajo: barra de actividad, panel izquierdo, zona central (controles,
// lienzo y tabla) y panel del proyecto. En pantalla ancha los paneles se pliegan y se
// redimensionan (react-resizable-panels guarda los tamaños); en estrecha, solo la demo web, se
// apilan.
import type { Graph, GraphNode } from '@pulse/shared';
import { useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  usePanelRef,
  type PanelImperativeHandle,
} from 'react-resizable-panels';
import { useWorkbenchStore } from '../../store/workbench.js';
import { availableViews, type SourceViews } from './sourceViews.js';
import { ActivityBar } from './ActivityBar.js';
import { ProjectPanel } from './ProjectPanel.js';
import { ProjectRail } from './ProjectRail.js';
import { SidePanel } from './SidePanel.js';
import { useWorkbenchShortcuts } from './useShortcuts.js';

const WIDE_QUERY = '(min-width: 1024px)';

function useWide(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(WIDE_QUERY);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
  );
}

/** Pliega o despliega el panel según el almacén; lee el estado al ejecutarse, no del render. */
function useSyncPanel(
  ref: React.RefObject<PanelImperativeHandle | null>,
  open: boolean,
  key: 'sideOpen' | 'projectOpen',
) {
  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const wanted = useWorkbenchStore.getState()[key];
    if (wanted && panel.isCollapsed()) panel.expand();
    if (!wanted && !panel.isCollapsed()) panel.collapse();
  }, [ref, open, key]);
}

export interface WorkbenchProps {
  graph: Graph;
  /**
   * Vistas del panel izquierdo que pone la fuente de datos: escenarios en la simulación, conexión
   * en vivo. Una vista que no se da desaparece de la barra de actividad.
   */
  sourceViews?: SourceViews;
  /** Acciones sobre el recurso elegido, al pie de su detalle (en vivo, enviarle un mensaje). */
  nodeActions?: (node: GraphNode) => ReactNode;
  /** Zona central: controles, lienzo y tabla de ejecución. */
  children: ReactNode;
}

export function Workbench(props: WorkbenchProps) {
  useWorkbenchShortcuts();
  return useWide() ? <WideWorkbench {...props} /> : <NarrowWorkbench {...props} />;
}

const separatorClass =
  'w-px bg-line transition-colors data-[separator=hover]:bg-accent/60 data-[separator=active]:bg-accent focus-visible:bg-accent focus-visible:outline-2 focus-visible:outline-accent';

function WideWorkbench({ graph, sourceViews = {}, nodeActions, children }: WorkbenchProps) {
  const sideOpen = useWorkbenchStore((s) => s.sideOpen);
  const projectOpen = useWorkbenchStore((s) => s.projectOpen);
  const setSideOpen = useWorkbenchStore((s) => s.setSideOpen);
  const setProjectOpen = useWorkbenchStore((s) => s.setProjectOpen);
  const sideRef = usePanelRef();
  const projectRef = usePanelRef();
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'pulse-workbench',
    storage: localStorage,
    // Solo los anchos que elige el usuario, no los ajustes por cambiar la ventana. Si un panel
    // está plegado lo guarda el almacén, porque plegar con el botón o el atajo no cuenta aquí.
    onlySaveAfterUserInteractions: true,
  });

  useSyncPanel(sideRef, sideOpen, 'sideOpen');
  useSyncPanel(projectRef, projectOpen, 'projectOpen');

  return (
    <div className="flex min-h-0 flex-1">
      <ActivityBar orientation="vertical" available={availableViews(sourceViews)} />
      <Group
        id="pulse-workbench"
        orientation="horizontal"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
        className="min-w-0 flex-1"
      >
        <Panel
          id="side"
          panelRef={sideRef}
          collapsible
          // Al cambiar el tamaño de la ventana, los laterales conservan su ancho y crece el lienzo.
          groupResizeBehavior="preserve-pixel-size"
          collapsedSize={0}
          defaultSize={260}
          minSize={200}
          maxSize={420}
          // Arrastrar el borde hasta plegarlo también cuenta como cerrar el panel. Al montar no hay
          // tamaño previo y manda lo guardado en el almacén.
          onResize={(size, _id, prev) => prev && setSideOpen(size.inPixels > 0)}
        >
          {/* Plegado mide 0 px pero sus controles seguirían en el orden del Tab: se oculta. */}
          <div hidden={!sideOpen} className="h-full">
            <SidePanel graph={graph} sourceViews={sourceViews} />
          </div>
        </Panel>
        <Separator aria-label="Ancho del panel izquierdo" className={separatorClass} />
        <Panel id="main" minSize={420}>
          <main className="flex h-full min-w-0 flex-col">{children}</main>
        </Panel>
        <Separator aria-label="Ancho del panel del proyecto" className={separatorClass} />
        <Panel
          id="project"
          panelRef={projectRef}
          collapsible
          groupResizeBehavior="preserve-pixel-size"
          collapsedSize={0}
          defaultSize={360}
          minSize={300}
          maxSize={560}
          onResize={(size, _id, prev) => prev && setProjectOpen(size.inPixels > 0)}
        >
          <div hidden={!projectOpen} className="h-full">
            <ProjectPanel graph={graph} collapsible nodeActions={nodeActions} />
          </div>
        </Panel>
      </Group>
      <ProjectRail />
    </div>
  );
}

function NarrowWorkbench({ graph, sourceViews = {}, nodeActions, children }: WorkbenchProps) {
  const sideOpen = useWorkbenchStore((s) => s.sideOpen);
  const setSideOpen = useWorkbenchStore((s) => s.setSideOpen);

  // En pantalla estrecha el panel tapa el lienzo: empieza plegado, pero al volver a ancha se
  // respeta cómo lo tenía el usuario antes de estrechar la ventana.
  useLayoutEffect(() => {
    const wasOpen = useWorkbenchStore.getState().sideOpen;
    if (!wasOpen) return;
    setSideOpen(false);
    return () => setSideOpen(true);
  }, [setSideOpen]);

  return (
    <div className="flex flex-col">
      <ActivityBar orientation="horizontal" available={availableViews(sourceViews)} />
      <div className="relative">
        {sideOpen && (
          <div
            className="absolute inset-y-0 left-0 z-10 w-72 max-w-[85vw] border-r border-line shadow-xl shadow-black/50"
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSideOpen(false);
            }}
          >
            <SidePanel graph={graph} sourceViews={sourceViews} />
          </div>
        )}
        <main className="flex min-w-0 flex-col">{children}</main>
      </div>
      <div className="border-t border-line">
        <ProjectPanel graph={graph} collapsible={false} nodeActions={nodeActions} />
      </div>
    </div>
  );
}
