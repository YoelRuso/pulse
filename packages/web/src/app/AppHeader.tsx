import { hasCustomTitleBar } from '../platform.js';
import { useWorkbenchStore, type DataSource } from '../store/workbench.js';

export type StatusTone = 'ok' | 'warn' | 'err' | 'muted';

/** Lo que cuenta la cabecera de la fuente activa: un punto de color y una frase. */
export interface HeaderStatus {
  tone: StatusTone;
  text: string;
}

const DOT: Record<StatusTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  err: 'bg-err',
  muted: 'bg-muted',
};

const SOURCES: readonly { id: DataSource; label: string }[] = [
  { id: 'simulation', label: 'Simulación' },
  { id: 'live', label: 'En vivo' },
];

export function AppHeader({ projectName, status }: { projectName: string; status: HeaderStatus }) {
  const dataSource = useWorkbenchStore((s) => s.dataSource);
  const setDataSource = useWorkbenchStore((s) => s.setDataSource);
  const titleBar = hasCustomTitleBar();

  return (
    <header
      className={`flex items-center gap-3.5 border-b border-line bg-panel px-5 ${
        // Barra de título propia: alto fijo, el mismo que los botones de la ventana (56 px), y
        // hueco a la derecha para ellos (3 × 46 px).
        titleBar ? 'titlebar h-14 pr-40' : 'flex-wrap py-3'
      }`}
    >
      <div className="flex items-center gap-2.5">
        <svg
          width="26"
          height="26"
          viewBox="0 0 28 28"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="text-accent"
          aria-hidden="true"
        >
          <circle cx="6" cy="14" r="3" />
          <circle cx="22" cy="7" r="3" />
          <circle cx="22" cy="21" r="3" />
          <path d="M9 13l10-5M9 15l10 5" />
        </svg>
        <h1 className="text-base font-bold">
          Pulse <span className="font-normal text-muted">· {projectName}</span>
        </h1>
      </div>

      <div
        role="group"
        aria-label="Origen de los datos"
        className="titlebar-no-drag flex gap-1 rounded-lg border border-line bg-canvas p-[3px]"
      >
        {SOURCES.map((s) => {
          const active = dataSource === s.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={active}
              onClick={() => setDataSource(s.id)}
              className={`rounded-md px-3 py-1.5 text-[13px] font-semibold transition-colors ${active ? 'bg-accent text-canvas' : 'text-muted hover:text-soft'}`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <div role="status" className="flex min-w-0 items-center gap-2 text-xs text-soft">
        <span className={`h-2 w-2 rounded-full ${DOT[status.tone]}`} aria-hidden="true" />
        {status.text}
      </div>
    </header>
  );
}
