// Aspecto de cada tipo de recurso: el recuadro con su abreviatura, sus colores y su nombre.
import type { NodeKind } from '@pulse/shared';

export interface KindStyle {
  tile: string;
  bg: string;
  fg: string;
  name: string;
}

export const KIND_STYLES: Record<NodeKind, KindStyle> = {
  app: { tile: 'UI', bg: '#2B3340', fg: '#E6EDF3', name: 'Aplicación' },
  container: { tile: 'API', bg: '#13304F', fg: '#8CC2FF', name: 'Servicio' },
  apigateway: { tile: 'GW', bg: '#13304F', fg: '#8CC2FF', name: 'API Gateway' },
  topic: { tile: 'SNS', bg: '#2E2140', fg: '#D2A8FF', name: 'Tópico SNS' },
  eventbus: { tile: 'EB', bg: '#2E2140', fg: '#D2A8FF', name: 'Bus de eventos' },
  schedule: { tile: 'CRON', bg: '#2E2140', fg: '#D2A8FF', name: 'Programador' },
  queue: { tile: 'SQS', bg: '#3A2E10', fg: '#E3B341', name: 'Cola SQS' },
  stream: { tile: 'KDS', bg: '#3A2E10', fg: '#E3B341', name: 'Stream' },
  lambda: { tile: 'λ', bg: '#3B220F', fg: '#F0883E', name: 'Lambda' },
  statemachine: { tile: 'SFN', bg: '#3B220F', fg: '#F0883E', name: 'Step Functions' },
  bucket: { tile: 'S3', bg: '#12301F', fg: '#57C785', name: 'Bucket S3' },
  table: { tile: 'DDB', bg: '#12301F', fg: '#57C785', name: 'Tabla DynamoDB' },
  other: { tile: 'AWS', bg: '#2B3340', fg: '#9DA7B3', name: 'Otro recurso' },
};

export const NODE_WIDTH = 210;
export const NODE_HEIGHT = 58;
