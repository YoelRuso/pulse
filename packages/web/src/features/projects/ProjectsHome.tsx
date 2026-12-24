// Pantalla de inicio de la app de escritorio, como la de Visual Studio: los proyectos recientes,
// abrir otra carpeta o ver la simulación. Solo existe en escritorio: el navegador no llega al
// disco. Las rutas no llegan a la ventana; cada proyecto viene con un id opaco (ADR 0005).
import type { ProjectInfo, RecentProject } from '@pulse/shared';
import { useEffect, useMemo, useState } from 'react';
import { projectApi } from '../../platform.js';
import { useProjectStore } from '../../store/project.js';
import { useWorkbenchStore } from '../../store/workbench.js';
import { describeUpdate, hasNews } from '../about/aboutText.js';
import { useUpdatesStore } from '../about/updatesStore.js';
import { openedAgo } from './openedAgo.js';
import { ScreenHeader } from './ScreenHeader.js';

const FolderIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2.5 5.5a1.5 1.5 0 0 1 1.5-1.5h3.5l2 2H16a1.5 1.5 0 0 1 1.5 1.5v7.5A1.5 1.5 0 0 1 16 16.5H4A1.5 1.5 0 0 1 2.5 15z" />
  </svg>
);

const PlayIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    <circle cx="10" cy="10" r="7.5" />
    <path d="M8.5 7v6l4.5-3z" fill="currentColor" />
  </svg>
);

const action =
  'flex w-full items-center gap-3 rounded-lg border border-line bg-panel px-4 py-3 text-left transition-colors hover:border-accent/60 hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent';

export function ProjectsHome() {
  const api = useMemo(() => projectApi(), []);
  const [recent, setRecent] = useState<RecentProject[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openName = useProjectStore((s) => s.name);
  const setProject = useProjectStore((s) => s.setProject);
  const reloadProject = useProjectStore((s) => s.reload);
  const setDataSource = useWorkbenchStore((s) => s.setDataSource);
  const setHomeOpen = useWorkbenchStore((s) => s.setHomeOpen);
  const setWizardOpen = useWorkbenchStore((s) => s.setWizardOpen);
  const setAboutOpen = useWorkbenchStore((s) => s.setAboutOpen);
  const updates = useUpdatesStore((s) => s.status);
  const now = new Date();

  useEffect(() => {
    if (!api) return;
    api.recent().then(setRecent, () => {
      setRecent([]);
      setError('No se pudo leer la lista de proyectos recientes.');
    });
  }, [api]);

  if (!api) return null;

  /** Entra en el proyecto: el modo En vivo, con su configuración ya aplicada por el backend. */
  const enter = (info: ProjectInfo | null) => {
    if (!info) return;
    setProject(info.name);
    // Puede ser otra carpeta con el mismo nombre: se vuelve a leer todo.
    reloadProject();
    setDataSource('live');
    setHomeOpen(false);
    // Sin ninguna configuración, se ofrece el asistente (ADR 0014). «Ahora no» lo cierra.
    api
      .config()
      .then((status) => status.source === null && setWizardOpen(true))
      .catch(() => undefined);
  };
  const fail = (message: string) => () => setError(message);

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <ScreenHeader />

      <main className="flex-1 overflow-auto">
        <div className="mx-auto grid max-w-4xl gap-10 px-6 py-12 md:grid-cols-[1fr_17rem]">
          <section aria-labelledby="recent-title">
            <h2 id="recent-title" className="text-xl font-bold text-ink">
              Proyectos recientes
            </h2>
            <p className="mt-1 text-[13px] text-muted">
              Pulse lee la carpeta del proyecto y lo que corre en LocalStack. No cambia nada.
            </p>

            {recent === null ? (
              <p className="mt-6 text-[13px] text-muted">Cargando…</p>
            ) : recent.length === 0 ? (
              <div className="mt-6 rounded-lg border border-dashed border-line px-5 py-8 text-center text-[13px] text-muted">
                Aún no has abierto ningún proyecto. Elige su carpeta con «Abrir carpeta…».
              </div>
            ) : (
              <ul className="mt-6 flex flex-col gap-1.5">
                {recent.map((p) => (
                  <li key={p.id} className="group relative">
                    <button
                      type="button"
                      disabled={!p.available}
                      onClick={() =>
                        api.openRecent(p.id).then(enter, fail(`No se pudo abrir ${p.name}.`))
                      }
                      className="flex w-full items-center gap-3 rounded-lg border border-transparent px-3 py-2.5 pr-12 text-left transition-colors hover:border-line hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-transparent disabled:hover:bg-transparent"
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface text-soft">
                        <FolderIcon />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-semibold text-ink">{p.name}</span>
                          {p.name === openName && (
                            <span className="shrink-0 rounded-full bg-accent/15 px-2 py-px text-[11px] font-semibold text-accent">
                              Abierto
                            </span>
                          )}
                          {p.configured && (
                            <span
                              className="shrink-0 rounded-full bg-ok/15 px-2 py-px font-mono text-[10px] text-ok"
                              title="Tiene pulse.config.json en la raíz"
                            >
                              pulse.config.json
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-[12px] text-muted">
                          {p.available
                            ? `en ${p.location} · ${openedAgo(p.openedAt, now)}`
                            : 'No se encuentra la carpeta'}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Quitar ${p.name} de la lista`}
                      title="Quitar de la lista (la carpeta no se toca)"
                      onClick={() =>
                        api.forget(p.id).then(setRecent, fail('No se pudo quitar de la lista.'))
                      }
                      className="absolute top-1/2 right-2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-surface hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 14 14"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <path d="M3 3l8 8M11 3l-8 8" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error && (
              <p role="alert" className="mt-4 text-[13px] text-err">
                {error}
              </p>
            )}
          </section>

          <section aria-labelledby="start-title" className="flex flex-col gap-2">
            <h2
              id="start-title"
              className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase"
            >
              Empezar
            </h2>
            <button
              type="button"
              className={action}
              onClick={() => api.open().then(enter, fail('No se pudo abrir la carpeta.'))}
            >
              <span className="text-accent">
                <FolderIcon />
              </span>
              <span>
                <span className="block font-semibold text-ink">Abrir carpeta…</span>
                <span className="block text-[12px] text-muted">La raíz de tu proyecto</span>
              </span>
            </button>
            <button
              type="button"
              className={action}
              onClick={() => {
                setDataSource('simulation');
                setHomeOpen(false);
              }}
            >
              <span className="text-accent">
                <PlayIcon />
              </span>
              <span>
                <span className="block font-semibold text-ink">Ver la simulación</span>
                <span className="block text-[12px] text-muted">UrbanMove, sin LocalStack</span>
              </span>
            </button>
            {openName !== null && (
              <button type="button" className={`${action} mt-4`} onClick={() => setHomeOpen(false)}>
                <span>
                  <span className="block font-semibold text-ink">Volver a {openName}</span>
                  <span className="block text-[12px] text-muted">Sigue donde lo dejaste</span>
                </span>
              </button>
            )}
            {openName !== null && (
              <button
                type="button"
                className={action}
                onClick={() => {
                  setHomeOpen(false);
                  setWizardOpen(true);
                }}
              >
                <span>
                  <span className="block font-semibold text-ink">Configurar {openName}…</span>
                  <span className="block text-[12px] text-muted">
                    Servicios y conexiones que Pulse encuentra en la carpeta
                  </span>
                </span>
              </button>
            )}
          </section>
        </div>
      </main>

      <footer className="flex items-center justify-between gap-4 border-t border-line px-5 py-2 text-[12px] text-muted">
        <button
          type="button"
          onClick={() => setAboutOpen(true)}
          className="rounded px-1 hover:text-ink"
        >
          Acerca de Pulse{updates && ` ${updates.version}`}
        </button>
        {updates && hasNews(updates) && (
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            className="flex items-center gap-2 rounded px-1 font-semibold text-accent hover:underline"
          >
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
            {describeUpdate(updates)}
          </button>
        )}
      </footer>
    </div>
  );
}
