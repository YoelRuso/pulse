import { en } from './content/en.js';
import { es } from './content/es.js';
import { frameAt } from './scene/script.js';
import { createStage } from './scene/stage.js';
import { stillAt, storyTime } from './scroll.js';

const story = document.querySelector<HTMLElement>('.story');
const host = document.querySelector<HTMLElement>('.stage');
const button = document.querySelector<HTMLButtonElement>('.motion');
if (story && host && button) start(story, host, button);

markSystem();

function start(story: HTMLElement, host: HTMLElement, button: HTMLButtonElement) {
  const draw = createStage(host, (document.documentElement.lang === 'en' ? en : es).scene);
  const stops = [...story.querySelectorAll<HTMLElement>('.stop')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  /** Si se mueve el tráfico de fondo. Lo que depende del scroll lo mueve quien lee. */
  let playing = !reduced.matches;
  let visible = true;
  let seconds = 2;
  let shown: number | null = null;
  let last = 0;
  let request = 0;

  const target = () => {
    const top = story.offsetTop;
    const t = storyTime(
      scrollY - top,
      innerHeight,
      stops.map((s) => s.offsetTop),
      story.offsetHeight,
    );
    return reduced.matches ? stillAt(t) : t;
  };

  const tick = (now: number) => {
    request = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const goal = target();
    // Un poco de inercia: la rueda del ratón va a saltos y la cámara no.
    shown =
      shown === null || reduced.matches || Math.abs(goal - shown) < 0.0005
        ? goal
        : shown + (goal - shown) * (1 - Math.exp(-dt * 9));
    const frame = frameAt(shown);
    if (playing) seconds += dt;
    draw(frame, seconds);
    // Solo hace falta donde algo se mueve sin que nadie lo pida.
    button.classList.toggle('away', frame.ambient === 0);
    // Sin nada que mover se para: no gasta batería.
    if (visible && (shown !== goal || (playing && frame.ambient > 0))) wake();
  };
  const wake = () => {
    if (request === 0) request = requestAnimationFrame(tick);
  };

  const label = () => {
    button.textContent = (playing ? button.dataset.pause : button.dataset.play) ?? '';
  };
  button.hidden = false;
  button.addEventListener('click', () => {
    playing = !playing;
    label();
    wake();
  });
  reduced.addEventListener('change', () => {
    playing = !reduced.matches;
    label();
    wake();
  });
  new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true;
    wake();
  }).observe(story);
  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', wake);
  label();
  wake();
}

/** Destaca la descarga del sistema de quien mira. Si no se reconoce, quedan las dos iguales. */
function markSystem() {
  const agent = navigator.userAgent;
  const os = /Windows/.test(agent)
    ? 'windows'
    : /Linux/.test(agent) && !/Android/.test(agent)
      ? 'linux'
      : null;
  const own = document.querySelector<HTMLElement>(`[data-os='${os}']`);
  if (!own) return;
  for (const link of document.querySelectorAll('[data-os]'))
    link.classList.toggle('quiet', link !== own);
  // La suya, la primera también al recorrerlas con el teclado.
  own.parentElement?.prepend(own);
}
