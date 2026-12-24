// Las actualizaciones, paso a paso y siempre a petición: buscar, descargar e instalar (ADR 0017).
// No sabe nada de Electron: quien descarga e instala entra como `UpdaterPort`.
import type { UpdateNote, UpdateStatus } from '@pulse/shared';

export interface UpdaterPort {
  /** La versión nueva, o `null` si esta es la última. */
  check(): Promise<{ version: string; notes: UpdateNote[] } | null>;
  /** Descarga la última encontrada y comprueba que es la publicada. */
  download(onProgress: (percent: number) => void): Promise<void>;
  /** Instala lo descargado y reinicia la app. Falla si no se pudo (o si no se dio permiso). */
  install(): void;
}

export interface UpdateServiceOptions {
  version: string;
  /** `null` si esta copia no se puede actualizar sola. */
  updater: UpdaterPort | null;
  auto: boolean;
  saveAuto: (auto: boolean) => Promise<void>;
  onChange: (status: UpdateStatus) => void;
  /** Lo que se espera antes de instalar, para que la ventana llegue a pintar que está en ello. */
  installDelayMs?: number;
}

export class UpdateService {
  private current: UpdateStatus;

  constructor(private readonly options: UpdateServiceOptions) {
    this.current = {
      version: options.version,
      supported: options.updater !== null,
      auto: options.auto,
      phase: 'idle',
      next: null,
      percent: 0,
      error: null,
    };
  }

  get status(): UpdateStatus {
    return this.current;
  }

  private set(change: Partial<UpdateStatus>): void {
    this.current = { ...this.current, ...change };
    this.options.onChange(this.current);
  }

  /** `silent`: la comprobación al abrir. Si falla (sin conexión, por ejemplo) no se dice nada. */
  async check({ silent = false } = {}): Promise<UpdateStatus> {
    const { updater } = this.options;
    const { phase } = this.current;
    if (!updater || !['idle', 'current', 'available'].includes(phase)) return this.current;
    this.set({ phase: 'checking', error: null });
    try {
      const next = await updater.check();
      this.set(next ? { phase: 'available', next } : { phase: 'current', next: null });
    } catch (error) {
      console.warn('No se pudo buscar actualizaciones', error);
      this.set({
        // Lo que ya se sabía antes sigue valiendo.
        phase: this.current.next ? 'available' : 'idle',
        error: silent ? null : 'No se pudo consultar GitHub. Revisa la conexión y prueba otra vez.',
      });
    }
    return this.current;
  }

  async download(): Promise<UpdateStatus> {
    const { updater } = this.options;
    if (!updater || this.current.phase !== 'available') return this.current;
    this.set({ phase: 'downloading', percent: 0, error: null });
    try {
      await updater.download((value) => {
        // Llegan muchos avisos por segundo: solo se cuentan los que cambian lo que se ve.
        const percent = Math.min(100, Math.max(0, Math.floor(value)));
        if (this.current.phase === 'downloading' && percent !== this.current.percent)
          this.set({ percent });
      });
      this.set({ phase: 'ready', percent: 100 });
    } catch (error) {
      console.warn('No se pudo descargar la actualización', error);
      const mismatch = (error as { code?: unknown } | null)?.code === 'ERR_CHECKSUM_MISMATCH';
      this.set({
        phase: 'available',
        error: mismatch
          ? 'Lo descargado no coincide con lo publicado y se ha descartado. Prueba otra vez.'
          : 'No se pudo descargar. Revisa la conexión y prueba otra vez.',
      });
    }
    return this.current;
  }

  async install(): Promise<UpdateStatus> {
    const { updater, installDelayMs = 200 } = this.options;
    if (!updater || this.current.phase !== 'ready') return this.current;
    this.set({ phase: 'installing', error: null });
    await new Promise((r) => setTimeout(r, installDelayMs));
    try {
      updater.install();
    } catch (error) {
      console.warn('No se pudo instalar la actualización', error);
      this.set({ phase: 'ready', error: 'No se instaló: hace falta tu permiso para hacerlo.' });
    }
    return this.current;
  }

  async setAuto(auto: boolean): Promise<UpdateStatus> {
    await this.options.saveAuto(auto);
    this.set({ auto });
    return this.current;
  }
}
