// Puente mínimo entre la ventana y Electron. La ventana no tiene acceso a Node: solo ve lo que
// se expone aquí. Cada capacidad es una función concreta; nunca se expone `ipcRenderer`.
// Los nombres de canal se repiten aquí a propósito: el preload con sandbox no puede importar
// módulos del proceso principal (ver PROJECT_CHANNELS en main/project/ipc.ts y UPDATE_CHANNELS en
// main/updates/ipc.ts).
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('pulse', {
  isDesktop: true,
  platform: process.platform,
  project: {
    open: () => ipcRenderer.invoke('project:open'),
    current: () => ipcRenderer.invoke('project:current'),
    list: (dir: string) => ipcRenderer.invoke('project:list', dir),
    read: (file: string) => ipcRenderer.invoke('project:read', file),
    reload: () => ipcRenderer.invoke('project:reload'),
    recent: () => ipcRenderer.invoke('project:recent'),
    openRecent: (id: string) => ipcRenderer.invoke('project:open-recent', id),
    forget: (id: string) => ipcRenderer.invoke('project:forget', id),
    analyze: () => ipcRenderer.invoke('project:analyze'),
    config: () => ipcRenderer.invoke('project:config'),
    saveConfig: (config: unknown) => ipcRenderer.invoke('project:save-config', config),
    exportConfig: (overwrite: boolean) => ipcRenderer.invoke('project:export-config', overwrite),
    scenarios: () => ipcRenderer.invoke('project:scenarios'),
    saveScenarios: (own: unknown) => ipcRenderer.invoke('project:save-scenarios', own),
  },
  updates: {
    status: () => ipcRenderer.invoke('updates:status'),
    check: () => ipcRenderer.invoke('updates:check'),
    download: () => ipcRenderer.invoke('updates:download'),
    install: () => ipcRenderer.invoke('updates:install'),
    setAuto: (auto: boolean) => ipcRenderer.invoke('updates:set-auto', auto),
    /** Avisa de cada cambio de estado, sin pasar el evento de Electron. Devuelve cómo dejarlo. */
    onChange: (listener: (status: unknown) => void) => {
      const wrapped = (_event: unknown, status: unknown) => listener(status);
      ipcRenderer.on('updates:changed', wrapped);
      return () => ipcRenderer.off('updates:changed', wrapped);
    },
  },
});
