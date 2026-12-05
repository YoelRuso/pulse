import type { NodeKind } from '@pulse/shared';
import type { NodeStats } from '../../store/trace.js';

export interface Fact {
  label: string;
  value: string;
}

/** Datos de la pestaña Recurso según el tipo. Solo lo que sale de la traza: nada inventado. */
export function resourceFacts(kind: NodeKind, stats: NodeStats): Fact[] {
  const n = (v: number) => String(v);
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
