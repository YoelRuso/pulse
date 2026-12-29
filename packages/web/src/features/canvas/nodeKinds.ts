// Aspecto de cada tipo de recurso: sus colores y su nombre. El icono está en `KindIcon.tsx`.
import type { NodeKind } from '@pulse/shared';

export interface KindStyle {
  bg: string;
  fg: string;
  name: string;
}

export const KIND_STYLES: Record<NodeKind, KindStyle> = {
  app: { bg: '#2B3340', fg: '#E6EDF3', name: 'Aplicación' },
  container: { bg: '#13304F', fg: '#8CC2FF', name: 'Servicio' },
  apigateway: { bg: '#13304F', fg: '#8CC2FF', name: 'API Gateway' },
  topic: { bg: '#2E2140', fg: '#D2A8FF', name: 'Tópico SNS' },
  eventbus: { bg: '#2E2140', fg: '#D2A8FF', name: 'Bus de eventos' },
  schedule: { bg: '#2E2140', fg: '#D2A8FF', name: 'Programador' },
  queue: { bg: '#3A2E10', fg: '#E3B341', name: 'Cola SQS' },
  stream: { bg: '#3A2E10', fg: '#E3B341', name: 'Stream' },
  lambda: { bg: '#3B220F', fg: '#F0883E', name: 'Lambda' },
  statemachine: { bg: '#3B220F', fg: '#F0883E', name: 'Step Functions' },
  bucket: { bg: '#12301F', fg: '#57C785', name: 'Bucket S3' },
  table: { bg: '#12301F', fg: '#57C785', name: 'Tabla DynamoDB' },
  other: { bg: '#2B3340', fg: '#9DA7B3', name: 'Otro recurso' },
};

export const NODE_WIDTH = 210;
export const NODE_HEIGHT = 58;

/** Una caja plegada es un cuadrado con iconos y, debajo, su nombre (`FoldedNode.tsx`). */
export const FOLDED_SIZE = 112;
/** El nombre es más ancho que el cuadrado, va centrado y ocupa hasta dos líneas. */
export const FOLDED_LABEL_WIDTH = 150;
export const FOLDED_LABEL_HEIGHT = 36;
/** Del cuadrado al nombre: ahí asoman los contadores. */
export const FOLDED_LABEL_GAP = 14;

/**
 * Hasta dónde se acerca el lienzo al encuadrar. Con un tope, el nombre de una caja plegada, que
 * React Flow no cuenta, sobresale como mucho `FOLDED_OVERHANG` píxeles de pantalla.
 */
export const FIT_MAX_ZOOM = 1.2;
export const FOLDED_OVERHANG = Math.ceil((FOLDED_LABEL_GAP + FOLDED_LABEL_HEIGHT) * FIT_MAX_ZOOM);

/**
 * Tipos cuyo nombre es el identificador del recurso en AWS (`reservas-events`, `historial-q`) y
 * no un nombre puesto para personas: se escriben en monoespaciada, como los ARN y los mensajes.
 */
const HUMAN_NAMED: ReadonlySet<NodeKind> = new Set(['app', 'container']);

/** Clase de tipografía para el nombre de un recurso según su tipo. */
export function labelClass(kind: NodeKind): string {
  return HUMAN_NAMED.has(kind) ? '' : 'font-mono';
}
