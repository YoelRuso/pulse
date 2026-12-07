// Eventos de `GET /api/events` (ADR 0008). Cada mensaje SSE es un `LiveEvent` en JSON: se valida
// como cualquier dato que llega por la red, y lo que no se entiende se descarta.
import { LiveEvent } from '@pulse/shared';

export function parseLiveEvent(data: string): LiveEvent | null {
  try {
    return LiveEvent.safeParse(JSON.parse(data)).data ?? null;
  } catch {
    return null;
  }
}
