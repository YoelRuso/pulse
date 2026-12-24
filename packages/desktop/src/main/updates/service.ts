// Las actualizaciones, paso a paso y siempre a petición: buscar, descargar e instalar (ADR 0017).
// No sabe nada de Electron: quien descarga e instala entra como `UpdaterPort`.
import type { UpdateNote, UpdateStatus } from '@pulse/shared';
import type { UpdatePrefs } from './prefs.js';

/** Por qué no se instaló: sin permiso, porque falta lo descargado o por cualquier otro fallo. */
export type InstallFailure = 'permission' | 'missing' | 'failed';

export class InstallError extends Error {
  constructor(
    readonly reason: InstallFailure,
    message: string,
  ) {
    super(message);
  }
}

const INSTALL_ERRORS: Record<InstallFailure, string> = {
  permission: 'No se instaló: hace falta tu permiso para hacerlo.',
  missing: 'Ya no está lo que se descargó. Descárgalo otra vez.',
  failed: 'No se pudo instalar. Prueba otra vez o descárgala desde GitHub.',
};

export interface UpdaterPort {
  /** La versión nueva, o `null` si esta es la última. */
  check(): Promise<{ version: string; notes: UpdateNote[] } | null>;
  /** Descarga la última encontrada y comprueba que es la publicada. */
  download(onProgress: (percent: number) => void): Promise<void>;
  /** Instala lo descargado y reinicia la app. Falla con `InstallError` si no se pudo. */
  install(): Promise<void>;
}

export interface UpdateServiceOptions {
  version: string;
  /** `null` si esta copia no se puede actualizar sola. */
  updater: UpdaterPort | null;
  prefs: UpdatePrefs;
  savePrefs: (prefs: UpdatePrefs) => Promise<void>;
  onChange: (status: UpdateStatus) => void;
}

export class UpdateService {
  private current: UpdateStatus;

  constructor(private readonly options: UpdateServiceOptions) {
    const { attempt } = options.prefs;
    // En Windows el instalador corre con Pulse ya cerrado: si falla, solo se sabe al volver.
    const failed = attempt !== null && attempt.from === options.version;
    this.current = {
      version: options.version,
      supported: options.updater !== null,
      auto: options.prefs.auto,
      phase: 'idle',
      next: null,
      percent: 0,
      error: failed ? `La ${attempt.to} no llegó a instalarse.` : null,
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
    this.set({ phase: 'checking', ...(silent ? {} : { error: null }) });
    try {
      const next = await updater.check();
      this.set(next ? { phase: 'available', next } : { phase: 'current', next: null });
    } catch (error) {
      console.warn('No se pudo buscar actualizaciones', error);
      this.set({
        // Lo que ya se sabía antes sigue valiendo.
        phase: this.current.next ? 'available' : 'idle',
        ...(silent
          ? {}
          : { error: 'No se pudo consultar GitHub. Revisa la conexión y prueba otra vez.' }),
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
    const { updater, version } = this.options;
    const { phase, next, auto } = this.current;
    if (!updater || !next || phase !== 'ready') return this.current;
    this.set({ phase: 'installing', error: null });
    await this.remember({ auto, attempt: { from: version, to: next.version } });
    try {
      await updater.install();
    } catch (error) {
      console.warn('No se pudo instalar la actualización', error);
      await this.remember({ auto, attempt: null });
      const reason = error instanceof InstallError ? error.reason : 'failed';
      this.set({
        phase: reason === 'missing' ? 'available' : 'ready',
        error: INSTALL_ERRORS[reason],
      });
    }
    return this.current;
  }

  /** Apuntar el intento es una ayuda: si no se puede, se instala igual. */
  private async remember(prefs: UpdatePrefs): Promise<void> {
    await this.options.savePrefs(prefs).catch((error: unknown) => {
      console.warn('No se pudo guardar el estado de la actualización', error);
    });
  }

  async setAuto(auto: boolean): Promise<UpdateStatus> {
    await this.options.savePrefs({ auto, attempt: null });
    this.set({ auto });
    return this.current;
  }
}
