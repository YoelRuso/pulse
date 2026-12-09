// Cabecera de las pantallas de la app de escritorio que no son la mesa de trabajo (proyectos y
// asistente). En Windows hace de barra de título: se arrastra y deja sitio a los botones.
import type { ReactNode } from 'react';
import { hasCustomTitleBar } from '../../platform.js';

const Logo = () => (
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
);

export function ScreenHeader({ children }: { children?: ReactNode }) {
  return (
    <header
      className={`flex items-center gap-2.5 border-b border-line bg-panel px-5 ${hasCustomTitleBar() ? 'titlebar h-14 pr-40' : 'py-3'}`}
    >
      <Logo />
      <h1 className="text-base font-bold">
        Pulse
        {children && <span className="font-normal text-muted"> · {children}</span>}
      </h1>
    </header>
  );
}
