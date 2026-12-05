import type { RowStatus } from '../../store/trace.js';

/** Texto y color de cada estado de un salto, compartidos por la tabla y el inspector. */
export const STATUS_LABEL: Record<RowStatus, { text: string; className: string }> = {
  running: { text: 'En curso', className: 'text-accent' },
  ok: { text: 'OK', className: 'text-ok' },
  error: { text: 'Error', className: 'text-err' },
  dlq: { text: 'DLQ', className: 'text-err' },
};
