// Lo que cuenta la cabecera en el modo En vivo: si el backend y LocalStack responden, y qué se ha
// descubierto. Lógica pura: la usa `LiveView`.
import type { Connection } from '@pulse/shared';
import type { HeaderStatus } from '../../app/AppHeader.js';
import type { ChannelStatus } from './liveChannel.js';
import type { TopologyState } from './topologyState.js';

export function headerStatus(
  { topology, loading, error }: Pick<TopologyState, 'topology' | 'loading' | 'error'>,
  connection: Connection | null,
  channel: ChannelStatus,
): HeaderStatus {
  const where = connection ? new URL(connection.endpoint).host : 'LocalStack';
  // Sin canal, lo que se ve es de antes del corte: no se puede decir que todo vaya bien.
  if (channel === 'lost') {
    return { tone: 'err', text: 'Sin conexión con el backend · reintentando' };
  }
  if (error?.kind === 'unreachable') return { tone: 'err', text: `${where} no responde` };
  if (error) return { tone: 'err', text: 'Sin conexión con el backend' };
  if (topology) return { tone: 'ok', text: `Arquitectura descubierta en ${where}` };
  return { tone: 'muted', text: loading ? 'Descubriendo…' : 'Sin datos' };
}
