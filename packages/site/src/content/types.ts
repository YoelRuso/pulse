// Los textos de la web. Los dos idiomas cumplen el mismo tipo: si a uno le falta algo, no compila.
export interface Stop {
  title: string;
  text: string;
  /** Una línea más, para quien quiere el detalle. */
  detail?: string;
}

/** Uno de los primeros pasos, con el comando si se hace en la terminal. */
export interface Step {
  title: string;
  text: string;
  code?: string;
}

export interface Content {
  lang: 'es' | 'en';
  /** Dónde está esta versión, y la otra, dentro de la web. */
  path: string;
  other: { lang: 'es' | 'en'; path: string; label: string };
  meta: { title: string; description: string; image: string; imageAlt: string };
  skip: string;
  nav: { code: string; download: string };
  hero: { title: string; text: string; download: string; code: string; note: string };
  motion: { pause: string; play: string };
  /** Las paradas del mensaje, en orden. La última es la de la confianza. */
  stops: readonly [Stop, Stop, Stop, Stop, Stop];
  get: { title: string; text: string; windows: string; linux: string; note: string };
  start: { title: string; steps: readonly [Step, Step, Step] };
  footer: { license: string; author: string; authorUrl: string };
  scene: SceneText;
}

/** Lo que se lee dentro del lienzo. */
export interface SceneText {
  queued: string;
  attempt: string;
  send: string;
  computer: string;
  api: string;
  stock: string;
  body: { order: string; total: string; card: string };
  error: string;
}
