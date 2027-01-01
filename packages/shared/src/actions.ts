// Acciones que Pulse lanza contra LocalStack a petición del usuario (ADR 0009). Solo se lanzan
// cuando alguien pulsa el botón, y solo sobre recursos que el backend encuentra en LocalStack.
import { z } from 'zod';
import { Connection } from './connection.js';

/** Lo máximo que aceptan SNS y SQS en un mensaje: 256 KiB. */
export const MAX_MESSAGE_BYTES = 256 * 1024;

/**
 * Tamaño en bytes de un texto en UTF-8, que es como lo cuentan SNS y SQS. A mano: `shared` no
 * depende ni del navegador ni de Node.
 */
export function messageBytes(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    // Un sustituto suelto (0xD800-0xDFFF) se codifica como U+FFFD: 3 bytes, como en `TextEncoder`.
    bytes += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Los tópicos y colas FIFO acaban en `.fifo`, también en su ARN. */
export const isFifo = (arn: string) => arn.endsWith('.fifo');

const Target = z.string().min(1).max(1024);

/** Un texto que cabe en un mensaje de AWS: no vacío y hasta 256 KiB en bytes. */
const payloadText = (what: string) =>
  z
    .string()
    .min(1, { message: `${what} está vacío` })
    .refine((text) => messageBytes(text) <= MAX_MESSAGE_BYTES, {
      message: `${what} pasa de 256 KiB`,
    });

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Mensaje a un tópico SNS o a una cola SQS. */
export const MessageRequest = z
  .object({
    action: z.enum(['sns-publish', 'sqs-send']),
    /** El ARN del tópico o de la cola: el id de su nodo en el grafo. */
    target: Target,
    body: payloadText('El mensaje'),
    /** Grupo de mensajes: obligatorio en FIFO, que ordena los mensajes por grupo. */
    groupId: z
      .string()
      .regex(/^[A-Za-z0-9_.:-]{1,128}$/, {
        message: 'El grupo solo admite letras, números y _ . : - (hasta 128)',
      })
      .optional(),
  })
  .superRefine((req, ctx) => {
    if (isFifo(req.target) && req.groupId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['groupId'],
        message: 'Un destino FIFO necesita un grupo de mensajes',
      });
    }
  });
export type MessageRequest = z.infer<typeof MessageRequest>;

/** Invocar una Lambda y esperar su respuesta. Lambda solo acepta JSON como entrada. */
export const InvokeRequest = z.object({
  action: z.literal('lambda-invoke'),
  target: Target,
  payload: payloadText('La entrada').refine((text) => parseJson(text).ok, {
    message: 'La entrada de una Lambda tiene que ser JSON',
  }),
});
export type InvokeRequest = z.infer<typeof InvokeRequest>;

/** Un evento en un bus de EventBridge. Las reglas lo filtran por `source` y `detail-type`. */
export const PutEventRequest = z.object({
  action: z.literal('events-put'),
  target: Target,
  source: z
    .string()
    .regex(/^[^\s]{1,256}$/, { message: 'El origen no puede estar vacío ni tener espacios' })
    .refine((source) => !source.startsWith('aws.'), {
      message: 'Los orígenes «aws.» son de AWS: usa otro',
    }),
  detailType: z.string().trim().min(1, { message: 'Falta el tipo de detalle' }).max(128),
  detail: payloadText('El detalle').refine(
    (text) => {
      const parsed = parseJson(text);
      return (
        parsed.ok &&
        typeof parsed.value === 'object' &&
        parsed.value !== null &&
        !Array.isArray(parsed.value)
      );
    },
    { message: 'El detalle tiene que ser un objeto JSON' },
  ),
});
export type PutEventRequest = z.infer<typeof PutEventRequest>;

/** Subir un objeto de texto a un bucket S3: dispara sus notificaciones, si las tiene. */
export const PutObjectRequest = z.object({
  action: z.literal('s3-put'),
  target: Target,
  key: z
    .string()
    .min(1, { message: 'Falta la clave del objeto' })
    .max(1024)
    // Sin caracteres de control: no los admite S3 y en una clave solo confunden.
    .refine((key) => ![...key].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f), {
      message: 'La clave no puede tener caracteres de control',
    }),
  body: payloadText('El contenido'),
  contentType: z.enum(['application/json', 'text/plain']),
});
export type PutObjectRequest = z.infer<typeof PutObjectRequest>;

/** Lo que el usuario puede lanzar desde el detalle de un recurso (ADR 0009). */
export const ActionRequest = z.discriminatedUnion('action', [
  MessageRequest,
  InvokeRequest,
  PutEventRequest,
  PutObjectRequest,
]);
export type ActionRequest = z.infer<typeof ActionRequest>;
export type ActionKind = ActionRequest['action'];

/**
 * Va junto a la acción, en el mismo cuerpo, cuando quien la lanza lo decidió un rato antes (los pasos
 * de un escenario, ADR 0020): si el backend ya mira otro LocalStack, no la ejecuta.
 */
export const ActionGuard = z.object({ connection: Connection.optional() });
export type ActionGuard = z.infer<typeof ActionGuard>;

export const ActionResult = z.object({
  /** `MessageId`, id del evento, id de la invocación o `ETag` del objeto. */
  id: z.string(),
  /** Lo que devuelve una Lambda, recortado. */
  output: z.string().optional(),
  /** El final del log de una invocación. */
  logs: z.string().optional(),
  /** La Lambda ha fallado: `output` lleva el error. */
  failed: z.boolean().optional(),
});
export type ActionResult = z.infer<typeof ActionResult>;
