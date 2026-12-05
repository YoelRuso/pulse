// Árbol de archivos con el patrón ARIA `tree`: una sola fila en el orden del Tab y flechas para
// moverse (la lógica está en `treeKeys.ts`).
import type { DirEntry } from '@pulse/shared';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { keyAction, visibleRows } from './treeKeys.js';

export function FileTree({
  label,
  listings,
  expanded,
  activeFile,
  onExpand,
  onCollapse,
  onOpen,
}: {
  label: string;
  listings: ReadonlyMap<string, readonly DirEntry[]>;
  expanded: ReadonlySet<string>;
  activeFile: string | null;
  onExpand: (dir: string) => void;
  onCollapse: (dir: string) => void;
  onOpen: (file: string) => void;
}) {
  const rows = useMemo(() => visibleRows(listings, expanded), [listings, expanded]);
  const [focused, setFocused] = useState<string | null>(null);
  const refs = useRef(new Map<string, HTMLLIElement>());
  // Si la fila enfocada desaparece (se plegó su carpeta), el foco pasa a la primera.
  const current = rows.some((r) => r.entry.path === focused) ? focused : rows[0]?.entry.path;
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current || !current) return;
    moveFocus.current = false;
    refs.current.get(current)?.focus();
  }, [current]);

  const onKeyDown = (event: KeyboardEvent, path: string) => {
    const action = keyAction(rows, path, event.key, expanded);
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (action.type === 'focus') {
      moveFocus.current = true;
      setFocused(action.path);
    } else if (action.type === 'expand') onExpand(action.path);
    else if (action.type === 'collapse') onCollapse(action.path);
    else onOpen(action.path);
  };

  if (rows.length === 0) return <p className="p-3 text-[13px] text-muted">Carpeta vacía.</p>;

  return (
    <ul role="tree" aria-label={label} className="py-1">
      {rows.map((row) => {
        const { entry } = row;
        const isDir = entry.type === 'dir';
        const isOpen = isDir && expanded.has(entry.path);
        const active = entry.path === activeFile;
        return (
          <li
            key={entry.path}
            ref={(el) => {
              if (el) refs.current.set(entry.path, el);
              else refs.current.delete(entry.path);
            }}
            role="treeitem"
            aria-level={row.depth}
            aria-posinset={row.posInSet}
            aria-setsize={row.setSize}
            aria-expanded={isDir ? isOpen : undefined}
            aria-selected={active}
            tabIndex={entry.path === current ? 0 : -1}
            onFocus={() => setFocused(entry.path)}
            onKeyDown={(e) => onKeyDown(e, entry.path)}
            onClick={() => {
              setFocused(entry.path);
              if (!isDir) onOpen(entry.path);
              else if (isOpen) onCollapse(entry.path);
              else onExpand(entry.path);
            }}
            title={entry.path}
            className={`flex cursor-pointer items-center gap-1.5 py-[3px] pr-2 text-[13px] whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${active ? 'bg-selected text-ink' : 'text-soft hover:bg-surface hover:text-ink'}`}
            style={{ paddingLeft: `${(row.depth - 1) * 14 + 8}px` }}
          >
            <span aria-hidden="true" className="w-3 shrink-0 text-center text-[10px] text-muted">
              {isDir ? (isOpen ? '▾' : '▸') : ''}
            </span>
            <span aria-hidden="true" className={isDir ? 'text-warn' : 'text-muted'}>
              {isDir ? '▤' : '▢'}
            </span>
            <span className="truncate">{entry.name}</span>
          </li>
        );
      })}
    </ul>
  );
}
