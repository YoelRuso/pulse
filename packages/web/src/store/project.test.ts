import { describe, expect, it } from 'vitest';
import {
  CANVAS_TAB,
  INITIAL_PROJECT,
  MAX_FILE_TABS,
  tabReducers,
  type ProjectState,
} from './project.js';

const state = (patch: Partial<ProjectState> = {}): ProjectState => ({
  ...INITIAL_PROJECT,
  ...patch,
});

describe('openFile', () => {
  it('abre el archivo y lo activa', () => {
    expect(tabReducers.openFile(state(), 'src/app.ts')).toEqual({
      openFiles: ['src/app.ts'],
      activeTab: 'src/app.ts',
    });
  });

  it('no duplica un archivo ya abierto: solo lo activa', () => {
    const s = state({ openFiles: ['a', 'b'], activeTab: 'b' });
    expect(tabReducers.openFile(s, 'a')).toEqual({ activeTab: 'a' });
  });

  it(`con ${MAX_FILE_TABS} pestañas cierra la más antigua`, () => {
    const openFiles = Array.from({ length: MAX_FILE_TABS }, (_, i) => `f${i}`);
    const next = tabReducers.openFile(state({ openFiles }), 'nuevo');
    expect(next.openFiles).toHaveLength(MAX_FILE_TABS);
    expect(next.openFiles?.[0]).toBe('f1');
    expect(next.openFiles?.at(-1)).toBe('nuevo');
  });
});

describe('closeFile', () => {
  it('al cerrar la activa pasa a la vecina', () => {
    const s = state({ openFiles: ['a', 'b', 'c'], activeTab: 'b' });
    expect(tabReducers.closeFile(s, 'b')).toEqual({ openFiles: ['a', 'c'], activeTab: 'c' });
  });

  it('al cerrar la última activa pasa a la anterior', () => {
    const s = state({ openFiles: ['a', 'b'], activeTab: 'b' });
    expect(tabReducers.closeFile(s, 'b')).toEqual({ openFiles: ['a'], activeTab: 'a' });
  });

  it('sin archivos vuelve al lienzo', () => {
    const s = state({ openFiles: ['a'], activeTab: 'a' });
    expect(tabReducers.closeFile(s, 'a')).toEqual({ openFiles: [], activeTab: CANVAS_TAB });
  });

  it('cerrar otra pestaña no cambia la activa', () => {
    const s = state({ openFiles: ['a', 'b'], activeTab: 'a' });
    expect(tabReducers.closeFile(s, 'b')).toEqual({ openFiles: ['a'] });
  });
});

describe('toggleDir', () => {
  it('despliega y pliega', () => {
    const opened = tabReducers.toggleDir(state(), 'src');
    expect(opened.expanded?.has('src')).toBe(true);
    const closed = tabReducers.toggleDir(state({ expanded: opened.expanded ?? new Set() }), 'src');
    expect(closed.expanded?.has('src')).toBe(false);
  });
});
