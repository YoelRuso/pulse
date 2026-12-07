// Acciones que Pulse lanza contra LocalStack a petición del usuario (ADR 0009). Solo se envía
// cuando alguien pulsa el botón, y solo a recursos que el backend encuentra en LocalStack.
import { z } from 'zod';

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

export const SendAction = z.enum(['sns-publish', 'sqs-send']);
export type SendAction = z.infer<typeof SendAction>;

export const SendRequest = z
  .object({
    action: SendAction,
    /** El ARN del tópico o de la cola: el id de su nodo en el grafo. */
    target: z.string().min(1).max(1024),
    body: z
      .string()
      .min(1, { message: 'El mensaje está vacío' })
      .refine((text) => messageBytes(text) <= MAX_MESSAGE_BYTES, {
        message: 'El mensaje pasa de 256 KiB, el máximo de SNS y SQS',
      }),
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
export type SendRequest = z.infer<typeof SendRequest>;

export const SendResult = z.object({ messageId: z.string() });
export type SendResult = z.infer<typeof SendResult>;
