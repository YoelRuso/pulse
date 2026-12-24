// Cómo se cuenta la salud de un servicio propio de `pulse.config.json` (ADR 0013). Puro: lo usan
// el nodo del lienzo, la tarjeta de una caja plegada y el detalle.
import { isExtraNodeId, type ServiceHealth } from '@pulse/shared';

/**
 * Lo que se sabe de un servicio propio. Además de lo que contesta su URL de salud, puede no
 * tenerla (`unchecked`) o tenerla y no haber llegado aún la primera respuesta (`checking`).
 */
export type ServiceState = ServiceHealth['status'] | 'checking' | 'unchecked';

/** `undefined` si el nodo no es un servicio propio: de un recurso de LocalStack no hay salud. */
export function serviceState(
  id: string,
  hasHealthUrl: boolean,
  health: ServiceHealth | undefined,
): ServiceState | undefined {
  if (!isExtraNodeId(id)) return undefined;
  return health?.status ?? (hasHealthUrl ? 'checking' : 'unchecked');
}

const LABEL: Record<ServiceState, string> = {
  up: 'Responde',
  down: 'Falla',
  // No se dice «apagado»: un servicio parado y uno colgado se ven igual desde fuera.
  unreachable: 'No responde',
  checking: 'Comprobando…',
  unchecked: 'Sin comprobar',
};

export function serviceLabel(state: ServiceState, code?: number): string {
  const answered = state === 'up' || state === 'down';
  return answered && code !== undefined ? `${LABEL[state]} (${code})` : LABEL[state];
}

/** Color del punto: verde si responde bien, rojo si falla, gris si no contesta y hueco si no se sabe. */
export const SERVICE_DOT: Record<ServiceState, string> = {
  up: 'border-ok bg-ok',
  down: 'border-err bg-err',
  unreachable: 'border-muted bg-muted',
  checking: 'border-muted bg-canvas',
  unchecked: 'border-muted bg-canvas',
};

/** Color del texto del estado en la tarjeta. */
export const SERVICE_TEXT: Record<ServiceState, string> = {
  up: 'text-ok',
  down: 'text-err',
  unreachable: 'text-soft',
  checking: 'text-muted',
  unchecked: 'text-muted',
};

/**
 * El aviso de una caja plegada: cuántos de sus servicios fallan y cuántos no responden, o nada si van
 * bien. Nombra a los servicios porque va detrás del resumen («1 cola · 1 DLQ»), y «falla» a secas
 * sería de la DLQ.
 */
export function foldedServiceNote(
  failing: number,
  unreachable: number,
): { state: 'down' | 'unreachable'; text: string } | undefined {
  const services = (n: number) => (n === 1 ? 'un servicio' : `${n} servicios`);
  const fails = failing === 1 ? 'falla' : 'fallan';
  const silent = unreachable === 1 ? 'no responde' : 'no responden';
  if (failing > 0) {
    const rest = unreachable > 0 ? ` y ${unreachable} ${silent}` : '';
    return { state: 'down', text: `${services(failing)} ${fails}${rest}` };
  }
  if (unreachable > 0) return { state: 'unreachable', text: `${services(unreachable)} ${silent}` };
  return undefined;
}
