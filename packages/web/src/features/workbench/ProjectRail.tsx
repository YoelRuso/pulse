// Barra de iconos del panel del proyecto, a la derecha: el reflejo de la barra de actividad. Se
// ve siempre, también con el panel plegado, así que siempre hay por dónde volver a abrirlo.
import type { ReactNode } from 'react';
import { useWorkbenchStore, type ProjectTab } from '../../store/workbench.js';
import { DetailIcon, FilesIcon, LogsIcon } from './icons.js';

const TABS: readonly { id: ProjectTab; label: string; icon: ReactNode }[] = [
  { id: 'detail', label: 'Detalle', icon: <DetailIcon /> },
  { id: 'files', label: 'Archivos', icon: <FilesIcon /> },
  { id: 'logs', label: 'Logs', icon: <LogsIcon /> },
];

export function ProjectRail() {
  const open = useWorkbenchStore((s) => s.projectOpen);
  const tab = useWorkbenchStore((s) => s.projectTab);
  const setProjectOpen = useWorkbenchStore((s) => s.setProjectOpen);
  const setProjectTab = useWorkbenchStore((s) => s.setProjectTab);

  return (
    <nav
      aria-label="Panel del proyecto: vistas"
      className="flex w-12 shrink-0 flex-col items-center gap-1 border-l border-line bg-panel p-1"
    >
      {TABS.map((t) => {
        const active = open && tab === t.id;
        return (
          <button
            key={t.id}
            type="button"
            aria-pressed={active}
            aria-label={t.label}
            title={`${t.label} (Ctrl+Alt+B pliega el panel)`}
            // Como a la izquierda: la vista abierta pliega el panel; otra lo abre en ella.
            onClick={() => {
              if (active) {
                setProjectOpen(false);
                return;
              }
              setProjectTab(t.id);
              setProjectOpen(true);
            }}
            className={`relative grid h-10 w-10 place-items-center rounded-md transition-colors ${active ? 'text-ink' : 'text-muted hover:text-soft'}`}
          >
            {active && (
              <span
                aria-hidden="true"
                className="absolute top-2 -right-1 bottom-2 w-0.5 bg-accent"
              />
            )}
            {t.icon}
          </button>
        );
      })}
    </nav>
  );
}
