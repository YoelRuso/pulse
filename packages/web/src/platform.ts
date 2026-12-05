// Dónde corre el front: en la app de escritorio el preload expone `window.pulse`
// (packages/desktop/src/preload). En el navegador no existe.

export interface PulseBridge {
  isDesktop: true;
  platform: string;
}

declare global {
  interface Window {
    pulse?: PulseBridge;
  }
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.pulse?.isDesktop === true;
}
