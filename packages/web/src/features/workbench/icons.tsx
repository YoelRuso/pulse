// Iconos de la barra de actividad y de los paneles. Decorativos: el nombre lo pone el botón.
const base = {
  width: 20,
  height: 20,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export const HomeIcon = () => (
  <svg {...base}>
    <path d="M3 9.5 10 3.5l7 6" />
    <path d="M5 8v8.5h3.5v-5h3v5H15V8" />
  </svg>
);

export const ScenariosIcon = () => (
  <svg {...base}>
    <circle cx="10" cy="10" r="7.5" />
    <path d="M8.5 7v6l4.5-3z" fill="currentColor" />
  </svg>
);

export const ResourcesIcon = () => (
  <svg {...base}>
    <rect x="3" y="3" width="5.5" height="5.5" rx="1.2" />
    <rect x="11.5" y="3" width="5.5" height="5.5" rx="1.2" />
    <rect x="3" y="11.5" width="5.5" height="5.5" rx="1.2" />
    <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.2" />
  </svg>
);

export const ConnectionIcon = () => (
  <svg {...base}>
    <path d="M7 3v4M13 3v4" />
    <path d="M5 7h10v3a5 5 0 0 1-10 0z" />
    <path d="M10 15v2.5" />
  </svg>
);

export const SettingsIcon = () => (
  <svg {...base}>
    <circle cx="10" cy="10" r="2.6" />
    <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
  </svg>
);

export const AboutIcon = () => (
  <svg {...base}>
    <circle cx="10" cy="10" r="7.2" />
    <path d="M10 9.2v4.3M10 6.4v.1" />
  </svg>
);

export const DetailIcon = () => (
  <svg {...base}>
    <rect x="3" y="3" width="14" height="14" rx="2" />
    <path d="M6.5 7h7M6.5 10h7M6.5 13h4" />
  </svg>
);

export const FilesIcon = () => (
  <svg {...base}>
    <path d="M3 5.5a1.5 1.5 0 0 1 1.5-1.5h3.2l1.6 1.8h6.2A1.5 1.5 0 0 1 17 7.3v7.2a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z" />
  </svg>
);

export const LogsIcon = () => (
  <svg {...base}>
    <path d="M4 5h12M4 8.5h8M4 12h12M4 15.5h6" />
  </svg>
);

/** Flecha para plegar: apunta hacia el borde por el que se va el panel. */
export const CollapseIcon = ({ side }: { side: 'left' | 'right' }) => (
  <svg {...base} width={16} height={16}>
    <path d={side === 'left' ? 'M12 5l-5 5 5 5' : 'M8 5l5 5-5 5'} />
  </svg>
);

export const ExecutionsIcon = () => (
  <svg {...base}>
    <path d="M3 10h3l2-5 4 10 2-5h3" />
  </svg>
);
