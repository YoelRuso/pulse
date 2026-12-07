// Lectura de ARN. El descubrimiento nunca construye un ARN a mano (no supone cuenta ni región):
// usa los que devuelve LocalStack y de ellos saca el servicio y el nombre.
import type { NodeKind } from '@pulse/shared';

export interface Arn {
  service: string;
  region: string;
  account: string;
  /** Lo que va tras la cuenta: `nombre`, `function:nombre`, `table/nombre/stream/…`. */
  resource: string;
}

/** `arn:partición:servicio:región:cuenta:recurso`. El recurso puede llevar `:` dentro. */
export function parseArn(value: string): Arn | null {
  const parts = value.split(':');
  if (parts.length < 6 || parts[0] !== 'arn') return null;
  const [, , service = '', region = '', account = ''] = parts;
  const resource = parts.slice(5).join(':');
  if (!service || !resource) return null;
  return { service, region, account, resource };
}

/** Nombre legible del recurso: lo último que lo identifica, sin tipo delante. */
export function resourceName(value: string): string {
  const arn = parseArn(value);
  if (!arn) return value;
  const { service, resource } = arn;
  if (service === 'lambda') return resource.split(':')[1] ?? resource;
  if (service === 'dynamodb') return resource.split('/')[1] ?? resource;
  const sep = resource.includes('/') ? '/' : ':';
  return resource.split(sep).filter(Boolean).at(-1) ?? resource;
}

const KIND_BY_SERVICE: Record<string, NodeKind> = {
  sns: 'topic',
  sqs: 'queue',
  lambda: 'lambda',
  s3: 'bucket',
  events: 'eventbus',
  scheduler: 'schedule',
  kinesis: 'stream',
  states: 'statemachine',
  apigateway: 'apigateway',
  'execute-api': 'apigateway',
};

/** Tipo de nodo de un recurso del que solo se conoce el ARN. */
export function kindOfArn(value: string): NodeKind {
  const arn = parseArn(value);
  if (!arn) return 'other';
  if (arn.service === 'dynamodb') return arn.resource.includes('/stream/') ? 'stream' : 'table';
  return KIND_BY_SERVICE[arn.service] ?? 'other';
}

/**
 * ARN de una función sin versión ni alias (`…:function:nombre:2` → `…:function:nombre`), para
 * que todas las referencias a la misma función caigan en el mismo nodo.
 */
export function unqualifiedFunctionArn(value: string): string {
  const arn = parseArn(value);
  if (arn?.service !== 'lambda') return value;
  const parts = value.split(':');
  return parts.length > 7 ? parts.slice(0, 7).join(':') : value;
}
