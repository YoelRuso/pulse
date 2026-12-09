// Punto de entrada como librería: la app de escritorio arranca el backend dentro de su proceso.
export { buildApp, type AppOptions } from './app.js';
export { loadConfig, type Config } from './config.js';
export { ProjectState, loadProject, type ProjectLoad } from './project/state.js';
export { readProjectFolder } from './project/folder.js';
