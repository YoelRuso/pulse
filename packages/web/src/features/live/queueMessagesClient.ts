// Mensajes de una cola a través del backend, validados al llegar.
import { QueueMessages } from '@pulse/shared';
import { apiRequest } from './connectionClient.js';

export async function fetchQueueMessages(
  id: string,
  fetchFn?: typeof fetch,
): Promise<QueueMessages> {
  const result = await apiRequest(
    QueueMessages,
    `/api/queues/messages?${new URLSearchParams({ id })}`,
    {},
    fetchFn,
  );
  if (!result.ok) throw new Error(result.message);
  return result.value;
}
