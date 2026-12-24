import type { ReactNode } from 'react';
import {
  useEffectiveSideView,
  useWorkbenchStore,
  type SideView,
  type SourceView,
} from '../../store/workbench.js';
import { isDesktop } from '../../platform.js';
import { hasNews } from '../about/aboutText.js';
import { useUpdatesStore } from '../about/updatesStore.js';
import {
  AboutIcon,
  ConnectionIcon,
  HomeIcon,
  ExecutionsIcon,
  ResourcesIcon,
  ScenariosIcon,
  SettingsIcon,
} from './icons.js';

const VIEWS: readonly { id: SideView; label: string; icon: ReactNode }[] = [
  { id: 'scenarios', label: 'Escenarios', icon: <ScenariosIcon /> },
  { id: 'executions', label: 'Ejecuciones', icon: <ExecutionsIcon /> },
  { id: 'resources', label: 'Recursos', icon: <ResourcesIcon /> },
  { id: 'connection', label: 'Conexión', icon: <ConnectionIcon /> },
];

const button =
  'grid h-10 w-10 place-items-center rounded-md transition-colors disabled:cursor-not-allowed';

/** Barra de iconos. En vertical a la izquierda; en pantallas estrechas, en horizontal arriba. */
export function ActivityBar({
  orientation,
  available,
}: {
  orientation: 'vertical' | 'horizontal';
  /** Las vistas que ofrece la fuente de datos, además de Recursos. */
  available: readonly SourceView[];
}) {
  const sideView = useEffectiveSideView(available);
  const sideOpen = useWorkbenchStore((s) => s.sideOpen);
  const toggleSideView = useWorkbenchStore((s) => s.toggleSideView);
  const setSideOpen = useWorkbenchStore((s) => s.setSideOpen);
  const setHomeOpen = useWorkbenchStore((s) => s.setHomeOpen);
  const setAboutOpen = useWorkbenchStore((s) => s.setAboutOpen);
  const news = useUpdatesStore((s) => hasNews(s.status));
  const vertical = orientation === 'vertical';

  return (
    <nav
      aria-label="Herramientas"
      className={`flex shrink-0 gap-1 border-line bg-panel p-1 ${vertical ? 'w-12 flex-col items-center border-r' : 'items-center border-b'}`}
    >
      {isDesktop() && (
        <>
          <button
            type="button"
            aria-label="Proyectos"
            title="Proyectos: vuelve a la lista de proyectos recientes"
            onClick={() => setHomeOpen(true)}
            className={`${button} text-muted hover:text-soft`}
          >
            <HomeIcon />
          </button>
          <span
            aria-hidden="true"
            className={`bg-line ${vertical ? 'my-1 h-px w-6' : 'mx-1 h-6 w-px'}`}
          />
        </>
      )}
      {VIEWS.filter((v) => v.id === 'resources' || available.includes(v.id)).map((v) => {
        const active = sideOpen && sideView === v.id;
        return (
          <button
            key={v.id}
            type="button"
            aria-pressed={active}
            aria-label={v.label}
            title={`${v.label} (Ctrl+B pliega el panel)`}
            // Se decide por lo que se ve: en vivo puede verse Recursos con Escenarios guardado.
            onClick={() => (active ? setSideOpen(false) : toggleSideView(v.id))}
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
      {isDesktop() && (
        <button
          type="button"
          aria-label={news ? 'Acerca de Pulse: hay una versión nueva' : 'Acerca de Pulse'}
          title={news ? 'Hay una versión nueva de Pulse' : 'Acerca de Pulse'}
          onClick={() => setAboutOpen(true)}
          className={`${button} relative text-muted hover:text-soft`}
        >
          <AboutIcon />
          {news && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-accent"
            />
          )}
        </button>
      )}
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
