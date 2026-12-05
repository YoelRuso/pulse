import type { ReactNode } from 'react';
import { CollapseIcon } from './icons.js';

/** Cabecera de un panel lateral: título y botón de plegar con su atajo. */
export function PanelHeader({
  title,
  side,
  shortcut,
  onCollapse,
  children,
}: {
  title?: string;
  side: 'left' | 'right';
  shortcut: string;
  onCollapse: () => void;
  children?: ReactNode;
}) {
  const label = `Plegar panel (${shortcut})`;
  return (
    <div className="flex min-h-10 items-center gap-2 border-b border-line pl-3">
      {title && (
        <h2 className="flex-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
          {title}
        </h2>
      )}
      {children}
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={onCollapse}
        className="mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-surface hover:text-ink"
      >
        <CollapseIcon side={side} />
      </button>
    </div>
  );
}
