import type { ReactNode } from 'react';
import { isDesktop } from '../../platform.js';

/**
 * Estado vacío de Archivos y Logs mientras llegan sus PR. En la web explica que hace falta la
 * app de escritorio; en el escritorio, que hace falta abrir un proyecto.
 */
export function EmptyFeature({
  icon,
  title,
  desktopText,
}: {
  icon: ReactNode;
  title: string;
  desktopText: string;
}) {
  const desktop = isDesktop();
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-surface text-muted">
        {icon}
      </span>
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      {desktop ? (
        <>
          <p className="max-w-64 text-[13px] text-muted">{desktopText}</p>
          <button
            type="button"
            disabled
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] font-semibold text-muted"
          >
            Abrir proyecto (próximamente)
          </button>
        </>
      ) : (
        <p className="max-w-64 text-[13px] text-muted">
          Disponible en la app de escritorio de Pulse, que puede leer el proyecto que tengas
          abierto. Esta demo web solo reproduce flujos de ejemplo.
        </p>
      )}
    </div>
  );
}
