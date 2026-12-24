// Lo que se dice de las actualizaciones según su estado, sin React para poder probarlo.
import type { UpdateStatus } from '@pulse/shared';

/** Una frase con cómo está la cosa. */
export function describeUpdate(status: UpdateStatus): string {
  const next = status.next?.version ?? '';
  switch (status.phase) {
    case 'idle':
      return status.supported
        ? 'Aún no se ha comprobado si hay una versión nueva.'
        : 'Esta copia no se actualiza sola. Descarga las versiones nuevas desde GitHub.';
    case 'checking':
      return 'Buscando una versión nueva…';
    case 'current':
      return 'Tienes la última versión.';
    case 'available':
      return `Hay una versión nueva: ${next}.`;
    case 'downloading':
      return `Descargando la ${next}…`;
    case 'ready':
      return `La ${next} está descargada. Se instala al reiniciar Pulse.`;
    case 'installing':
      return `Instalando la ${next}…`;
  }
}

/** Si merece un aviso fuera del diálogo: solo cuando hay algo que hacer. */
export function hasNews(status: UpdateStatus | null): boolean {
  return status?.phase === 'available' || status?.phase === 'ready';
}
