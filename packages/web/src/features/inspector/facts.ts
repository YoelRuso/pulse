import type { NodeKind } from '@pulse/shared';
import type { NodeStats } from '../../store/trace.js';

export interface Fact {
  label: string;
  value: string;
}

/**
 * Datos de la pestaña Recurso según el tipo. Solo lo que se sabe de verdad: de la traza en la
 * simulación y de LocalStack en vivo, donde por ahora solo las colas tienen contadores (ADR 0008).
 */
export function resourceFacts(
  kind: NodeKind,
  stats: NodeStats,
  source: 'trace' | 'live' = 'trace',
): Fact[] {
  const n = (v: number) => String(v);
  if (source === 'live') {
    if (kind !== 'queue') return [];
    return [
      { label: 'Mensajes visibles', value: n(stats.queued) },
      { label: 'En proceso', value: n(stats.inFlight) },
      { label: 'Con retraso', value: n(stats.delayed) },
    ];
  }
  switch (kind) {
    case 'queue':
    case 'stream':
      return [
        { label: 'Mensajes visibles', value: n(stats.queued) },
        { label: 'Recibidos', value: n(stats.received) },
        { label: 'Entregados', value: n(stats.sent) },
      ];
    case 'lambda':
    case 'statemachine':
      return [
        { label: 'Invocaciones', value: n(stats.received) },
        { label: 'Errores', value: n(stats.errors) },
      ];
    case 'container':
    case 'apigateway':
      return [
        { label: 'Mensajes recibidos', value: n(stats.received) },
        { label: 'Mensajes enviados', value: n(stats.sent) },
        { label: 'Errores', value: n(stats.errors) },
      ];
    default:
      return [{ label: 'Mensajes', value: n(stats.received + stats.sent) }];
  }
}
