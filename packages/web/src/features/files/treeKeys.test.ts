import type { DirEntry } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { keyAction, visibleRows } from './treeKeys.js';

const dir = (path: string): DirEntry => ({
  name: path.split('/').at(-1) ?? path,
  path,
  type: 'dir',
  size: 0,
});
const file = (path: string): DirEntry => ({ ...dir(path), type: 'file', size: 10 });

const listings = new Map<string, DirEntry[]>([
  ['', [dir('src'), dir('infra'), file('README.md')]],
  ['src', [dir('src/handlers'), file('src/app.ts')]],
  ['src/handlers', [file('src/handlers/pago.py')]],
  ['infra', [file('infra/main.tf')]],
]);

describe('visibleRows', () => {
  it('solo muestra el contenido de las carpetas desplegadas', () => {
    const rows = visibleRows(listings, new Set(['src']));
    expect(rows.map((r) => r.entry.path)).toEqual([
      'src',
      'src/handlers',
      'src/app.ts',
      'infra',
      'README.md',
    ]);
    expect(rows[1]).toMatchObject({ depth: 2, parent: 'src', posInSet: 1, setSize: 2 });
  });
});

describe('keyAction', () => {
  const expanded = new Set(['src']);
  const rows = visibleRows(listings, expanded);
  const act = (focused: string, key: string) => keyAction(rows, focused, key, expanded);

  it('flechas arriba y abajo, Inicio y Fin', () => {
    expect(act('src', 'ArrowDown')).toEqual({ type: 'focus', path: 'src/handlers' });
    expect(act('src', 'ArrowUp')).toBeNull();
    expect(act('src/app.ts', 'Home')).toEqual({ type: 'focus', path: 'src' });
    expect(act('src', 'End')).toEqual({ type: 'focus', path: 'README.md' });
  });

  it('derecha despliega una carpeta plegada o entra en una desplegada', () => {
    expect(act('infra', 'ArrowRight')).toEqual({ type: 'expand', path: 'infra' });
    expect(act('src', 'ArrowRight')).toEqual({ type: 'focus', path: 'src/handlers' });
    expect(act('README.md', 'ArrowRight')).toBeNull();
  });

  it('izquierda pliega una carpeta desplegada o sube a la carpeta padre', () => {
    expect(act('src', 'ArrowLeft')).toEqual({ type: 'collapse', path: 'src' });
    expect(act('src/app.ts', 'ArrowLeft')).toEqual({ type: 'focus', path: 'src' });
    expect(act('README.md', 'ArrowLeft')).toBeNull();
  });

  it('Intro abre un archivo o pliega y despliega una carpeta', () => {
    expect(act('src/app.ts', 'Enter')).toEqual({ type: 'open', path: 'src/app.ts' });
    expect(act('infra', 'Enter')).toEqual({ type: 'expand', path: 'infra' });
    expect(act('src', ' ')).toEqual({ type: 'collapse', path: 'src' });
  });

  it('ignora otras teclas', () => {
    expect(act('src', 'a')).toBeNull();
  });
});
