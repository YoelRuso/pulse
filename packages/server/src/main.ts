import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { readProjectFolder } from './project/folder.js';
import { ProjectState } from './project/state.js';

const config = loadConfig();
// Con `PULSE_PROJECT`, el `pulse.config.json` de esa carpeta (ADR 0013).
const project = new ProjectState(config.project ? await readProjectFolder(config.project) : null);
const app = buildApp(config, { project });

// Solo escucha en local: el tablero no se expone a la red.
await app.listen({ port: config.port, host: '127.0.0.1' });

// Cierre ordenado en Ctrl+C o parada del proceso para que `preClose` limpie las colas espía.
let closing = false;
const shutdown = () => {
  if (closing) return;
  closing = true;
  void app.close().finally(() => process.exit(0));
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
