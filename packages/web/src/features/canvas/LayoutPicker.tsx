// Selector de la forma de repartir los recursos, en una esquina del lienzo.
import { Panel } from '@xyflow/react';
import { useWorkbenchStore } from '../../store/workbench.js';
import { LAYOUT_LABELS, LAYOUT_MODES } from './layoutModes.js';

export function LayoutPicker({
  onReset,
  onFoldAll,
  onUnfoldAll,
}: {
  onReset?: (() => void) | undefined;
  /** En las formas con cajas: plegarlas todas o desplegarlas todas (`collapse.ts`). */
  onFoldAll?: (() => void) | undefined;
  onUnfoldAll?: (() => void) | undefined;
}) {
  const layoutMode = useWorkbenchStore((s) => s.layoutMode);
  const setLayoutMode = useWorkbenchStore((s) => s.setLayoutMode);

  return (
    <Panel position="top-left">
      <div
        role="group"
        aria-label="Disposición"
        className="flex gap-1 rounded-lg border border-line bg-panel p-1 shadow-md shadow-black/40"
      >
        {LAYOUT_MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={layoutMode === mode}
            title={LAYOUT_LABELS[mode].hint}
            className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${layoutMode === mode ? 'border-accent bg-selected text-ink' : 'border-transparent text-muted hover:text-ink'}`}
            onClick={() => setLayoutMode(mode)}
          >
            {LAYOUT_LABELS[mode].name}
          </button>
        ))}
        {onFoldAll && onUnfoldAll && (
          <span className="flex gap-1 border-l border-line pl-1">
            <button
              type="button"
              title="Cada caja en una tarjeta: se ve el mapa entero"
              className="min-h-8 rounded-md border border-transparent px-2.5 py-1 text-xs font-semibold text-muted transition-colors hover:text-ink"
              onClick={onFoldAll}
            >
              Plegar todo
            </button>
            <button
              type="button"
              title="Abre todas las cajas"
              className="min-h-8 rounded-md border border-transparent px-2.5 py-1 text-xs font-semibold text-muted transition-colors hover:text-ink"
              onClick={onUnfoldAll}
            >
              Desplegar todo
            </button>
          </span>
        )}
        {onReset && (
          // Solo si se ha movido algo a mano en esta disposición.
          <button
            type="button"
            title="Olvida lo que has movido y vuelve a colocar los recursos"
            className="min-h-8 rounded-md border border-l border-transparent border-l-line px-2.5 py-1 text-xs font-semibold text-muted transition-colors hover:text-ink"
            onClick={onReset}
          >
            Reordenar
          </button>
        )}
      </div>
    </Panel>
  );
}
