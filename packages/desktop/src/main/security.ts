// Política de seguridad de la ventana, en funciones puras para poder probarla sin Electron.

/** Solo se navega dentro de la propia app; cualquier otro origen se bloquea. */
export function isAllowedNavigation(url: string, appOrigin: string): boolean {
  try {
    return new URL(url).origin === appOrigin;
  } catch {
    return false;
  }
}

/** Enlaces que se pueden abrir en el navegador del sistema: solo https. */
export function isExternalLink(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Permisos que la app concede; el resto (cámara, micrófono, notificaciones…) se deniegan. */
export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write']);
