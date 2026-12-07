// Salida de la app: esperar a que el backend se cierre, pero no para siempre.

/** Lo que se espera al backend al salir antes de irse sin él. */
export const QUIT_TIMEOUT_MS = 3000;

/**
 * Espera a `closing` como mucho `ms`. Devuelve si terminó a tiempo; un fallo al cerrar cuenta
 * como terminado, porque no hay nada más que esperar.
 */
export function closeWithin(closing: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    closing.then(
      () => {
        clearTimeout(timer);
        resolve(true);
      },
      () => {
        clearTimeout(timer);
        resolve(true);
      },
    );
  });
}
