import { describe, expect, it } from 'vitest';
import { parseNotes } from './notes.js';

describe('parseNotes', () => {
  it('separa títulos, puntos y párrafos, sin etiquetas', () => {
    const html =
      '<p>Pulse llega a Linux.</p>\n<h3>Añadido</h3>\n<ul>\n<li>Paquete <code>.deb</code>\npara Mint.</li>\n<li><p>Otro &amp; más</p></li>\n</ul>';
    expect(parseNotes(html)).toEqual([
      { kind: 'text', text: 'Pulse llega a Linux.' },
      { kind: 'heading', text: 'Añadido' },
      { kind: 'item', text: 'Paquete .deb para Mint.' },
      { kind: 'item', text: 'Otro & más' },
    ]);
  });

  it('decodifica una sola vez y deja las entidades desconocidas', () => {
    expect(parseNotes('<p>&amp;lt;b&amp;gt; &#39;x&#x27; &foo; &#99999999;</p>')).toEqual([
      { kind: 'text', text: "&lt;b&gt; 'x' &foo; &#99999999;" },
    ]);
  });

  it('sin bloques se queda con el texto; vacío, sin notas', () => {
    expect(parseNotes('solo texto')).toEqual([{ kind: 'text', text: 'solo texto' }]);
    expect(parseNotes(' ')).toEqual([]);
  });

  it('acota el número de notas y su longitud', () => {
    const notes = parseNotes(`<p>${'a'.repeat(5000)}</p>${'<li>b</li>'.repeat(500)}`);
    expect(notes).toHaveLength(100);
    expect(notes[0]?.text).toHaveLength(1000);
  });
});
