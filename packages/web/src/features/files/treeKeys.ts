// Árbol de archivos en funciones puras: las filas visibles y qué hace cada tecla, según el patrón
// ARIA de árbol (https://www.w3.org/WAI/ARIA/apg/patterns/treeview/).
import type { DirEntry } from '@pulse/shared';

export interface TreeRow {
  entry: DirEntry;
  depth: number;
  /** Ruta de la carpeta que la contiene ('' para la raíz). */
  parent: string;
  posInSet: number;
  setSize: number;
}

/** Filas visibles: las de la raíz y, de cada carpeta desplegada y ya cargada, las de dentro. */
export function visibleRows(
  listings: ReadonlyMap<string, readonly DirEntry[]>,
  expanded: ReadonlySet<string>,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (dir: string, depth: number) => {
    const entries = listings.get(dir) ?? [];
    entries.forEach((entry, i) => {
      rows.push({ entry, depth, parent: dir, posInSet: i + 1, setSize: entries.length });
      if (entry.type === 'dir' && expanded.has(entry.path)) walk(entry.path, depth + 1);
    });
  };
  walk('', 1);
  return rows;
}

export type TreeAction =
  | { type: 'focus'; path: string }
  | { type: 'expand'; path: string }
  | { type: 'collapse'; path: string }
  | { type: 'open'; path: string };

/** Qué hacer con una tecla sobre la fila `focused`; `null` si la tecla no es del árbol. */
export function keyAction(
  rows: readonly TreeRow[],
  focused: string,
  key: string,
  expanded: ReadonlySet<string>,
): TreeAction | null {
  const index = rows.findIndex((r) => r.entry.path === focused);
  const row = rows[index];
  if (!row) return null;
  const at = (i: number): TreeAction | null => {
    const target = rows[i];
    return target ? { type: 'focus', path: target.entry.path } : null;
  };
  const isDir = row.entry.type === 'dir';
  const isOpen = isDir && expanded.has(row.entry.path);

  switch (key) {
    case 'ArrowDown':
      return at(index + 1);
    case 'ArrowUp':
      return at(index - 1);
    case 'Home':
      return at(0);
    case 'End':
      return at(rows.length - 1);
    case 'ArrowRight':
      if (!isDir) return null;
      return isOpen ? at(index + 1) : { type: 'expand', path: row.entry.path };
    case 'ArrowLeft':
      if (isOpen) return { type: 'collapse', path: row.entry.path };
      return row.parent === '' ? null : { type: 'focus', path: row.parent };
    case 'Enter':
    case ' ':
      if (!isDir) return { type: 'open', path: row.entry.path };
      return isOpen
        ? { type: 'collapse', path: row.entry.path }
        : { type: 'expand', path: row.entry.path };
    default:
      return null;
  }
}
