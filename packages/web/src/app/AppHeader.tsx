export function AppHeader({ projectName }: { projectName: string }) {
  return (
    <header className="flex flex-wrap items-center gap-3.5 border-b border-line bg-panel px-5 py-3">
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
        className="flex gap-1 rounded-lg border border-line bg-canvas p-[3px]"
      >
        <button
          type="button"
          aria-pressed="true"
          className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-semibold text-canvas"
        >
          Simulación
        </button>
        <button
          type="button"
          disabled
          aria-describedby="live-soon"
          className="flex cursor-not-allowed items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-semibold text-muted"
        >
          En vivo
          <span id="live-soon" className="rounded bg-surface px-1.5 py-px text-[10px] font-medium">
            próximamente
          </span>
        </button>
      </div>

      <div className="flex items-center gap-2 text-xs text-soft">
        <span className="h-2 w-2 rounded-full bg-warn" aria-hidden="true" />
        Recorrido simulado con datos de ejemplo
      </div>
    </header>
  );
}
