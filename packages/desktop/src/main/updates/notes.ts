// Las notas de una versión llegan de GitHub en HTML. Se quedan en texto con su tipo de línea: la
// ventana las pinta como texto y nunca recibe HTML de fuera.
import type { UpdateNote } from '@pulse/shared';

const MAX_NOTES = 100;
const MAX_LENGTH = 1000;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decode(text: string): string {
  // Todas en una pasada: decodificar `&amp;` aparte convertiría `&amp;lt;` en `<`.
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[String(name).toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(String(hex), 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

function plain(html: string): string {
  const text = decode(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ''));
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);
}

export function parseNotes(html: string): UpdateNote[] {
  const notes: UpdateNote[] = [];
  for (const m of html.matchAll(/<(h[1-6]|li|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = plain(m[2] ?? '');
    if (text === '') continue;
    const tag = (m[1] ?? '').toLowerCase();
    notes.push({ kind: tag === 'li' ? 'item' : tag === 'p' ? 'text' : 'heading', text });
    if (notes.length === MAX_NOTES) break;
  }
  if (notes.length > 0) return notes;
  const text = plain(html);
  return text === '' ? [] : [{ kind: 'text', text }];
}
