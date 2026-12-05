import type { ReactNode } from 'react';
import { useWorkbenchStore, type SideView } from '../../store/workbench.js';
import { ResourcesIcon, ScenariosIcon, SettingsIcon } from './icons.js';

const VIEWS: readonly { id: SideView; label: string; icon: ReactNode }[] = [
  { id: 'scenarios', label: 'Escenarios', icon: <ScenariosIcon /> },
  { id: 'resources', label: 'Recursos', icon: <ResourcesIcon /> },
];

const button =
  'grid h-10 w-10 place-items-center rounded-md transition-colors disabled:cursor-not-allowed';

/** Barra de iconos. En vertical a la izquierda; en pantallas estrechas, en horizontal arriba. */
export function ActivityBar({ orientation }: { orientation: 'vertical' | 'horizontal' }) {
  const sideView = useWorkbenchStore((s) => s.sideView);
  const sideOpen = useWorkbenchStore((s) => s.sideOpen);
  const toggleSideView = useWorkbenchStore((s) => s.toggleSideView);
  const vertical = orientation === 'vertical';

  return (
    <nav
      aria-label="Herramientas"
      className={`flex shrink-0 gap-1 border-line bg-panel p-1 ${vertical ? 'w-12 flex-col items-center border-r' : 'items-center border-b'}`}
    >
      {VIEWS.map((v) => {
        const active = sideOpen && sideView === v.id;
        return (
          <button
            key={v.id}
            type="button"
            aria-pressed={active}
            aria-label={v.label}
            title={`${v.label} (Ctrl+B pliega el panel)`}
            onClick={() => toggleSideView(v.id)}
            className={`${button} relative ${active ? 'text-ink' : 'text-muted hover:text-soft'}`}
          >
            {active && (
              <span
                aria-hidden="true"
                className={`absolute bg-accent ${vertical ? 'top-2 bottom-2 -left-1 w-0.5' : 'right-2 -bottom-1 left-2 h-0.5'}`}
              />
            )}
            {v.icon}
          </button>
        );
      })}
      <span className="flex-1" />
      <button
        type="button"
        disabled
        aria-label="Ajustes (próximamente)"
        title="Ajustes (próximamente)"
        className={`${button} text-muted/60`}
      >
        <SettingsIcon />
      </button>
    </nav>
  );
}
