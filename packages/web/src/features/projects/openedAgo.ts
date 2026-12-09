// Cuándo se abrió un proyecto, dicho como lo diría una persona: «hace 5 min», «ayer», «el 3 dic».
// Puro, para probarlo sin reloj.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const relative = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
const date = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
const dateWithYear = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export function openedAgo(iso: string, now: Date): string {
  const then = new Date(iso);
  const diff = now.getTime() - then.getTime();
  if (Number.isNaN(diff)) return '';
  if (diff < MINUTE) return 'ahora mismo';
  if (diff < HOUR) return relative.format(-Math.floor(diff / MINUTE), 'minute');
  if (diff < DAY) return relative.format(-Math.floor(diff / HOUR), 'hour');
  if (diff < 7 * DAY) return relative.format(-Math.floor(diff / DAY), 'day');
  const format = then.getFullYear() === now.getFullYear() ? date : dateWithYear;
  return `el ${format.format(then)}`;
}
