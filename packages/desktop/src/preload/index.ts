// Puente mínimo entre la ventana y Electron. La ventana no tiene acceso a Node: solo ve lo que
// se expone aquí. Cada capacidad nueva (abrir proyecto, archivos…) se añade de forma explícita.
import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('pulse', {
  isDesktop: true,
  platform: process.platform,
});
