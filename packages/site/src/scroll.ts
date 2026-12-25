// Del scroll al guion. Cada parada empieza cuando su texto llega a media pantalla, así lo que se lee
// y lo que se ve van a la par.

/**
 * `tops`: dónde empieza cada parada en la página; `end`, dónde acaba la última. Devuelve de 0
 * (arriba del todo) a `tops.length + 1`.
 */
export function storyTime(
  scroll: number,
  viewport: number,
  tops: readonly number[],
  end: number,
): number {
  const marks = [0, ...tops.map((top) => top - viewport / 2), end - viewport];
  if (scroll <= 0) return 0;
  for (let i = 1; i < marks.length; i++) {
    const from = marks[i - 1]!;
    const to = marks[i]!;
    if (scroll < to) return i - 1 + (scroll - from) / Math.max(1, to - from);
  }
  return marks.length - 1;
}

/** Con menos movimiento no hay viaje: cada parada es una imagen fija, la que mejor la cuenta. */
export const STILLS = [0, 1.95, 2.6, 3.9, 4.9, 6] as const;

export function stillAt(t: number): number {
  // El texto de cada parada está centrado hacia un cuarto de su tramo.
  return STILLS[Math.min(STILLS.length - 1, Math.max(0, Math.floor(t)))]!;
}
