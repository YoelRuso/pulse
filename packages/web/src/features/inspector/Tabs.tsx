import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem<T extends string> {
  id: T;
  label: string;
}

/**
 * Pestañas con el patrón ARIA: una sola pestaña en el orden de tabulación y flechas, Inicio y
 * Fin para moverse entre ellas.
 */
export function Tabs<T extends string>({
  label,
  items,
  active,
  onChange,
  children,
  panelClassName = 'overflow-y-auto px-4 py-3.5',
}: {
  label: string;
  items: readonly TabItem<T>[];
  active: T;
  onChange: (id: T) => void;
  children: ReactNode;
  /** Clases del contenido; por defecto, con scroll y margen interior. */
  panelClassName?: string;
}) {
  const baseId = useId();
  const refs = useRef(new Map<T, HTMLButtonElement>());

  const focusAt = (index: number) => {
    const item = items[(index + items.length) % items.length];
    if (!item) return;
    onChange(item.id);
    refs.current.get(item.id)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: items.length - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focusAt(next);
  };

  return (
    <>
      <div role="tablist" aria-label={label} className="flex gap-1 border-b border-line px-4">
        {items.map((item, index) => {
          const selected = item.id === active;
          return (
            <button
              key={item.id}
              ref={(el) => {
                if (el) refs.current.set(item.id, el);
                else refs.current.delete(item.id);
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(item.id)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={`-mb-px border-b-2 px-2.5 py-2 text-[13px] font-semibold transition-colors ${selected ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-soft'}`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${active}`}
        tabIndex={0}
        className={`min-h-0 flex-1 ${panelClassName} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`}
      >
        {children}
      </div>
    </>
  );
}
