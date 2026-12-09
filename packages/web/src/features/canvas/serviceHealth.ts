// Cómo se cuenta la salud de un servicio propio de `pulse.config.json` (ADR 0013). Puro: lo usan
// el nodo del lienzo y el detalle.
import type { ServiceHealth } from '@pulse/shared';

export function serviceLabel(health: ServiceHealth): string {
  if (health.status === 'unreachable') return 'No responde';
  const code = health.code !== undefined ? ` (${health.code})` : '';
  return health.status === 'up' ? `Responde${code}` : `Falla${code}`;
}

/** Color del punto: verde si responde bien, rojo si falla y gris si no contesta. */
export const SERVICE_DOT: Record<ServiceHealth['status'], string> = {
  up: 'bg-ok',
  down: 'bg-err',
  unreachable: 'bg-muted',
};
