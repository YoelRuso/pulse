// Mensajes que hay ahora en una cola, para el detalle del recurso en vivo. Se leen sin consumirlos
// (ADR 0010): mirar una cola no cambia nada del proyecto observado.
import { z } from 'zod';

export const QueueMessage = z.object({
  messageId: z.string().min(1),
  /** El cuerpo tal como está en la cola, recortado si es muy largo. */
  body: z.string(),
  /** Se recortó: el original era más largo. */
  truncated: z.boolean().optional(),
  sentAt: z.string(),
  receiveCount: z.number().int().min(0),
  /** Solo en una DLQ: la cola de la que viene. */
  deadLetterSource: z.string().optional(),
});
export type QueueMessage = z.infer<typeof QueueMessage>;

export const QueueMessages = z.object({
  queue: z.string().min(1),
  /** Los más recientes primero, como mucho `MAX_QUEUE_MESSAGES`. */
  messages: z.array(QueueMessage),
  /** Cuántos había en la cola al leerla. */
  total: z.number().int().min(0),
});
export type QueueMessages = z.infer<typeof QueueMessages>;

/** Mensajes que se enseñan de una cola: los demás se cuentan pero no se envían. */
export const MAX_QUEUE_MESSAGES = 50;
/** Lo que se envía del cuerpo de cada mensaje. */
export const MAX_MESSAGE_BODY = 16_384;
