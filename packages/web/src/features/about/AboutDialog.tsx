// «Acerca de Pulse»: la versión y sus actualizaciones (ADR 0017). Solo en la app de escritorio: en
// el navegador no hay nada que actualizar.
import type { UpdateNote, UpdateStatus } from '@pulse/shared';
import { useEffect, useRef } from 'react';
import { useWorkbenchStore } from '../../store/workbench.js';
import { describeUpdate } from './aboutText.js';
import { requestUpdate, useUpdatesStore } from './updatesStore.js';

const REPO = 'https://github.com/YoelRuso/pulse';

const primary =
  'rounded-md bg-accent px-3.5 py-2 text-[13px] font-semibold text-canvas transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-60';
const secondary =
  'rounded-md border border-line px-3.5 py-2 text-[13px] font-semibold text-soft transition-colors hover:border-accent/60 hover:text-ink disabled:cursor-default disabled:opacity-60';
const link = 'text-accent underline-offset-2 hover:underline';

export function AboutDialog() {
  const open = useWorkbenchStore((s) => s.aboutOpen);
  const setOpen = useWorkbenchStore((s) => s.setAboutOpen);
  const status = useUpdatesStore((s) => s.status);
  const failed = useUpdatesStore((s) => s.failed);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="about-title"
      onClose={() => setOpen(false)}
      // Pulsar fuera lo cierra: el fondo es el propio `dialog`; el contenido, su hijo.
      onClick={(e) => e.target === e.currentTarget && setOpen(false)}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel text-sm text-ink shadow-2xl backdrop:bg-black/60"
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-10rem)] flex-col">
          <header className="flex items-start justify-between gap-4 px-6 pt-5">
            <div>
              <h2 id="about-title" className="text-lg font-bold">
                Acerca de Pulse
              </h2>
              {status && <p className="mt-0.5 text-[13px] text-muted">Versión {status.version}</p>}
            </div>
            <button
              type="button"
              aria-label="Cerrar"
              onClick={() => setOpen(false)}
              className="-mr-2 grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-surface hover:text-ink"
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
          </header>

          <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
            {status && <Updates status={status} />}
            {failed && (
              <p role="alert" className="mt-3 text-[13px] text-err">
                No se pudo completar la operación.
              </p>
            )}
          </div>

          <footer className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-6 py-3 text-[12px] text-muted">
            <span>Código abierto, licencia MIT</span>
            <a className={link} href={REPO} target="_blank" rel="noreferrer">
              Código en GitHub
            </a>
            <a className={link} href={`${REPO}/releases`} target="_blank" rel="noreferrer">
              Todas las versiones
            </a>
          </footer>
        </div>
      )}
    </dialog>
  );
}

function Updates({ status }: { status: UpdateStatus }) {
  const { phase, next } = status;
  return (
    <section aria-label="Actualizaciones">
      <p role="status" className="font-semibold">
        {describeUpdate(status)}
      </p>
      {status.error && (
        <p role="alert" className="mt-1 text-[13px] text-err">
          {status.error}
        </p>
      )}

      {phase === 'downloading' && (
        <div className="mt-3 flex items-center gap-3">
          <progress
            aria-label="Descarga"
            max={100}
            value={status.percent}
            className="h-1.5 flex-1 accent-accent"
          />
          <span className="w-10 text-right font-mono text-[12px] text-muted">
            {status.percent} %
          </span>
        </div>
      )}

      {next && next.notes.length > 0 && <Notes version={next.version} notes={next.notes} />}

      {status.supported && (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
            <Actions status={status} />
          </div>
          <label className="mt-5 flex items-start gap-2.5 text-[13px] text-soft">
            <input
              type="checkbox"
              checked={status.auto}
              onChange={(e) => {
                const auto = e.target.checked;
                void requestUpdate((api) => api.setAuto(auto));
              }}
              className="mt-0.5 accent-accent"
            />
            <span>
              Buscar una versión nueva al abrir Pulse
              <span className="block text-[12px] text-muted">
                Se pregunta a GitHub cuál es la última. No se envía nada de tus proyectos, y solo se
                descarga si lo pides.
              </span>
            </span>
          </label>
        </>
      )}
    </section>
  );
}

function Actions({ status }: { status: UpdateStatus }) {
  const { phase } = status;
  if (phase === 'ready' || phase === 'installing')
    return (
      <button
        type="button"
        className={primary}
        disabled={phase === 'installing'}
        onClick={() => void requestUpdate((api) => api.install())}
      >
        Reiniciar para actualizar
      </button>
    );
  if (phase === 'available' || phase === 'downloading')
    return (
      <button
        type="button"
        className={primary}
        disabled={phase === 'downloading'}
        onClick={() => void requestUpdate((api) => api.download())}
      >
        Descargar
      </button>
    );
  return (
    <button
      type="button"
      className={secondary}
      disabled={phase === 'checking'}
      onClick={() => void requestUpdate((api) => api.check())}
    >
      Buscar actualizaciones
    </button>
  );
}

const NOTE_STYLE: Record<UpdateNote['kind'], string> = {
  heading: 'mt-2 font-semibold text-ink first:mt-0',
  item: "relative pl-3.5 before:absolute before:left-0 before:content-['·']",
  text: '',
};

function Notes({ version, notes }: { version: string; notes: readonly UpdateNote[] }) {
  return (
    <div
      role="region"
      aria-label={`Qué trae la ${version}`}
      // Se desplaza con el teclado aunque no tenga nada dentro que enfocar.
      tabIndex={0}
      className="mt-3 flex max-h-56 flex-col gap-1.5 overflow-auto rounded-lg border border-line bg-canvas px-4 py-3 text-[13px] text-soft"
    >
      {notes.map((note, i) => (
        <p key={i} className={NOTE_STYLE[note.kind]}>
          {note.text}
        </p>
      ))}
    </div>
  );
}
