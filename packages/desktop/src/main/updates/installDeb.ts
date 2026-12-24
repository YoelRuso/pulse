// Instalar el `.deb` descargado. No se deja a `electron-updater`: ante cualquier fallo, también si se
// cancela la contraseña, prueba con `apt-get install -f`, que pide otra y da por buena una
// instalación que no ha ocurrido.
import { spawn } from 'node:child_process';
import { InstallError } from './service.js';

/** Lo que devuelve `pkexec` si se cierra su diálogo o no se consigue el permiso. */
const NOT_AUTHORIZED = new Set([126, 127]);

/**
 * Pide permiso con el diálogo del sistema e instala. No bloquea la ventana mientras tanto. `apt-get`
 * y no `dpkg`: resuelve las dependencias, y espera un poco si otro programa está instalando algo.
 */
export function installDeb(file: string, pkexec = 'pkexec'): Promise<void> {
  const args = ['/usr/bin/apt-get', 'install', '-y', '-o', 'DPkg::Lock::Timeout=30', file];
  return new Promise((resolve, reject) => {
    const child = spawn(pkexec, args, { stdio: 'ignore' });
    child.once('error', (error) => reject(new InstallError('failed', error.message)));
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else if (code !== null && NOT_AUTHORIZED.has(code))
        reject(new InstallError('permission', `pkexec terminó con ${code}`));
      else reject(new InstallError('failed', `apt-get terminó con ${code}`));
    });
  });
}
