import { useEffect } from 'react';
import { ErrorBoundary } from './app/ErrorBoundary.js';
import { LiveView } from './features/live/LiveView.js';
import { AboutDialog } from './features/about/AboutDialog.js';
import { watchUpdates } from './features/about/updatesStore.js';
import { ConfigWizard } from './features/projects/ConfigWizard.js';
import { ProjectsHome } from './features/projects/ProjectsHome.js';
import { urbanMove } from './features/simulation/fixture.js';
import { SimulationView } from './features/simulation/SimulationView.js';
import { isDesktop, projectApi } from './platform.js';
import { useProjectStore } from './store/project.js';
import { useWorkbenchStore } from './store/workbench.js';

/**
 * Raíz de la aplicación: elige la fuente de datos. La simulación reproduce los escenarios de
 * UrbanMove como demo; en vivo se pinta lo que el backend descubre en LocalStack. Las dos usan la
 * misma mesa de trabajo y el mismo lienzo. En la app de escritorio se empieza en la pantalla de
 * proyectos.
 */
export function App() {
  const dataSource = useWorkbenchStore((s) => s.dataSource);
  const homeOpen = useWorkbenchStore((s) => s.homeOpen);
  const wizardOpen = useWorkbenchStore((s) => s.wizardOpen);

  // Si al arrancar ya hay un proyecto abierto (las E2E entran con uno fijo), se va directo a él.
  useEffect(() => {
    projectApi()
      ?.current()
      .then((info) => {
        if (!info) return;
        useProjectStore.getState().setProject(info.name);
        useWorkbenchStore.getState().setHomeOpen(false);
      })
      .catch(() => undefined);
  }, []);

  // En el navegador no hay nada que escuchar.
  useEffect(() => watchUpdates(), []);

  if (homeOpen || wizardOpen) {
    return (
      <ErrorBoundary>
        <div className="flex min-h-dvh flex-col bg-canvas text-sm text-ink lg:h-dvh">
          {homeOpen ? <ProjectsHome /> : <ConfigWizard />}
        </div>
        {isDesktop() && <AboutDialog />}
      </ErrorBoundary>
    );
  }

  return (
    // En pantalla ancha todo cabe en la ventana; en estrecha la página hace scroll y el lienzo
    // tiene una altura fija para que siga siendo usable.
    <ErrorBoundary>
      <div className="flex min-h-dvh flex-col bg-canvas text-sm text-ink lg:h-dvh">
        {dataSource === 'live' ? <LiveView /> : <SimulationView fixture={urbanMove} />}
      </div>
      {isDesktop() && <AboutDialog />}
    </ErrorBoundary>
  );
}
