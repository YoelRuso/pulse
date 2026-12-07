import { urbanMove } from './features/simulation/fixture.js';
import { SimulationView } from './features/simulation/SimulationView.js';

/**
 * Raíz de la aplicación: elige la fuente de datos. Hoy solo existe la simulación, con los
 * escenarios de UrbanMove como demo; el modo en vivo será otra vista sobre la misma mesa de
 * trabajo.
 */
export function App() {
  return (
    // En pantalla ancha todo cabe en la ventana; en estrecha la página hace scroll y el lienzo
    // tiene una altura fija para que siga siendo usable.
    <div className="flex min-h-dvh flex-col bg-canvas text-sm text-ink lg:h-dvh">
      <SimulationView fixture={urbanMove} />
    </div>
  );
}
