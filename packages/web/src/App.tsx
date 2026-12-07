import { LiveView } from './features/live/LiveView.js';
import { urbanMove } from './features/simulation/fixture.js';
import { SimulationView } from './features/simulation/SimulationView.js';
import { useWorkbenchStore } from './store/workbench.js';

/**
 * Raíz de la aplicación: elige la fuente de datos. La simulación reproduce los escenarios de
 * UrbanMove como demo; en vivo se pinta lo que el backend descubre en LocalStack. Las dos usan la
 * misma mesa de trabajo y el mismo lienzo.
 */
export function App() {
  const dataSource = useWorkbenchStore((s) => s.dataSource);

  return (
    // En pantalla ancha todo cabe en la ventana; en estrecha la página hace scroll y el lienzo
    // tiene una altura fija para que siga siendo usable.
    <div className="flex min-h-dvh flex-col bg-canvas text-sm text-ink lg:h-dvh">
      {dataSource === 'live' ? <LiveView /> : <SimulationView fixture={urbanMove} />}
    </div>
  );
}
