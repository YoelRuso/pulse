// Lo que el detalle de una cola enseña de sus mensajes. Puro: recibe lo leído sin consumir.
import {
  MAX_MESSAGE_BODY,
  MAX_QUEUE_MESSAGES,
  type QueueMessage,
  type QueueMessages,
} from '@pulse/shared';
import type { PeekedMessage } from './peek.js';

/** Los más recientes primero y recortados: una cola llena no se envía entera a la ventana. */
export function toQueueMessages(queue: string, peeked: readonly PeekedMessage[]): QueueMessages {
  const messages = [...peeked]
    .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt))
    .slice(0, MAX_QUEUE_MESSAGES)
    .map((m): QueueMessage => {
      const truncated = m.body.length > MAX_MESSAGE_BODY;
      return {
        messageId: m.messageId,
        body: truncated ? m.body.slice(0, MAX_MESSAGE_BODY) : m.body,
        ...(truncated ? { truncated: true } : {}),
        sentAt: m.sentAt,
        receiveCount: m.receiveCount,
        ...(m.deadLetterSource ? { deadLetterSource: m.deadLetterSource } : {}),
      };
    });
  return { queue, messages, total: peeked.length };
}
