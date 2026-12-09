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
