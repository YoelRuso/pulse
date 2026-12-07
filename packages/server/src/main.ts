import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = buildApp(config);

// Solo escucha en local: el tablero no se expone a la red.
await app.listen({ port: config.port, host: '127.0.0.1' });
