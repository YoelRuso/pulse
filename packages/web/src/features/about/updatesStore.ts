// El estado de las actualizaciones en la ventana: una copia de lo que cuenta el proceso principal,
// que es quien manda (ADR 0017). Lo leen el diálogo y los avisos.
import type { UpdateStatus } from '@pulse/shared';
import { create } from 'zustand';
import { updatesApi, type UpdatesApi } from '../../platform.js';

interface UpdatesState {
  status: UpdateStatus | null;
  /** Un fallo al hablar con el proceso principal; los de la actualización van en `status`. */
  failed: boolean;
}

export const useUpdatesStore = create<UpdatesState>()(() => ({ status: null, failed: false }));

/** Pide un paso. El estado llega por el aviso de cambios y también como respuesta. */
export async function requestUpdate(step: (api: UpdatesApi) => Promise<UpdateStatus>) {
  const api = updatesApi();
  if (!api) return;
  try {
    useUpdatesStore.setState({ status: await step(api), failed: false });
  } catch {
    useUpdatesStore.setState({ failed: true });
  }
}

/** Empieza a escuchar. Devuelve cómo dejarlo. */
export function watchUpdates(): () => void {
  const api = updatesApi();
  if (!api) return () => undefined;
  const stop = api.onChange((status) => useUpdatesStore.setState({ status }));
  void requestUpdate((a) => a.status());
  return stop;
}
