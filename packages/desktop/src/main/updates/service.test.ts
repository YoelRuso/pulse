import type { UpdateStatus } from '@pulse/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateService, type UpdaterPort } from './service.js';

const NEXT = { version: '0.10.1', notes: [{ kind: 'item' as const, text: 'Algo nuevo' }] };

function setup(port: Partial<UpdaterPort> | null = {}) {
  const updater = port && {
    check: vi.fn(async () => NEXT),
    download: vi.fn(async () => undefined),
    install: vi.fn(),
    ...port,
  };
  const seen: UpdateStatus[] = [];
  const saveAuto = vi.fn(async () => undefined);
  const service = new UpdateService({
    version: '0.10.0',
    updater,
    auto: true,
    saveAuto,
    onChange: (s) => seen.push(s),
    installDelayMs: 0,
  });
  return { service, updater, seen, saveAuto };
}

describe('UpdateService', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('busca, descarga e instala, y cada paso espera a que se pida', async () => {
    const { service, updater, seen } = setup({
      download: async (onProgress) => [10.2, 10.9, 55, 130].forEach(onProgress),
    });
    await service.check();
    expect(service.status).toMatchObject({ phase: 'available', next: NEXT });
    await service.download();
    expect(service.status.phase).toBe('ready');
    expect(updater?.install).not.toHaveBeenCalled();
    await service.install();
    expect(updater?.install).toHaveBeenCalledOnce();
    // El progreso se avisa una vez por punto y sin pasar de 100.
    expect(seen.filter((s) => s.phase === 'downloading').map((s) => s.percent)).toEqual([
      0, 10, 55, 100,
    ]);
  });

  it('si esta es la última, lo dice', async () => {
    const { service } = setup({ check: async () => null });
    expect(await service.check()).toMatchObject({ phase: 'current', next: null, error: null });
  });

  it('sin conexión lo cuenta si se pidió, y calla si era la comprobación al abrir', async () => {
    const { service } = setup({ check: () => Promise.reject(new Error('net::ERR /ruta/local')) });
    expect((await service.check({ silent: true })).error).toBeNull();
    const { phase, error } = await service.check();
    expect(phase).toBe('idle');
    expect(error).toContain('GitHub');
    expect(error).not.toContain('/ruta');
  });

  it('un fallo al volver a buscar no olvida la versión encontrada', async () => {
    const check = vi.fn<UpdaterPort['check']>().mockResolvedValueOnce(NEXT);
    check.mockRejectedValueOnce(new Error('sin red'));
    const { service } = setup({ check });
    await service.check();
    expect(await service.check()).toMatchObject({ phase: 'available', next: NEXT });
  });

  it('una descarga que no coincide con la publicada se descarta y se puede repetir', async () => {
    const bad = Object.assign(new Error('sha512'), { code: 'ERR_CHECKSUM_MISMATCH' });
    const { service } = setup({ download: () => Promise.reject(bad) });
    await service.check();
    const status = await service.download();
    expect(status.phase).toBe('available');
    expect(status.error).toContain('no coincide');
  });

  it('si no se da permiso para instalar, sigue lista', async () => {
    const { service } = setup({
      install: () => {
        throw new Error('pkexec: 126');
      },
    });
    await service.check();
    await service.download();
    const status = await service.install();
    expect(status.phase).toBe('ready');
    expect(status.error).toContain('permiso');
  });

  it('no se salta pasos ni hace dos veces el mismo', async () => {
    const { service, updater } = setup();
    await service.download();
    await service.install();
    expect(updater?.download).not.toHaveBeenCalled();
    expect(updater?.install).not.toHaveBeenCalled();
    await Promise.all([service.check(), service.check()]);
    expect(updater?.check).toHaveBeenCalledOnce();
  });

  it('una copia que no se actualiza sola no intenta nada', async () => {
    const { service } = setup(null);
    expect(await service.check()).toMatchObject({ supported: false, phase: 'idle' });
  });

  it('guarda si se busca al abrir', async () => {
    const { service, saveAuto } = setup();
    expect((await service.setAuto(false)).auto).toBe(false);
    expect(saveAuto).toHaveBeenCalledWith(false);
  });
});
