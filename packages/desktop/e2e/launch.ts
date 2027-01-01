// Arranque de la app compilada para las E2E, con su propia carpeta de datos. La app recuerda las
// preferencias (ADR 0021): si compartieran carpeta, una ejecución cambiaría la siguiente.
import { _electron as electron, type ElectronApplication } from '@playwright/test';
import path from 'node:path';

export const desktopDir = path.resolve(import.meta.dirname, '..');

export function launchApp({
  project,
  data,
}: {
  project: string;
  data: string;
}): Promise<ElectronApplication> {
  return electron.launch({
    // En Linux de CI no hay sandbox de usuario para Chromium.
    args: process.env.CI && process.platform === 'linux' ? ['--no-sandbox', '.'] : ['.'],
    cwd: desktopDir,
    env: { ...process.env, PULSE_E2E_PROJECT: project, PULSE_E2E_DATA: data },
  });
}
