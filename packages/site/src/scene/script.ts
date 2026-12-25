// El guion: qué se ve en cada punto del scroll. Es una función pura de `t`, sin reloj ni DOM, así
// que bajar y subir por la página enseña siempre lo mismo. `t` va de 0 (portada) a 6 (final); cada
// parada ocupa una unidad: la primera va de 1 a 2.
import type { EdgeId, NodeId } from './world.js';

export const END = 6;

export type Mark = 'idle' | 'active' | 'ok' | 'error';

export interface Camera {
  /** El punto del mundo que queda en el centro del hueco libre. */
  x: number;
  y: number;
  /** Cuánto mundo cabe a lo ancho del hueco: menos es más cerca. */
  span: number;
  /** Inclinación de la portada, de 0 (de frente) a 1. */
  tilt: number;
}

export interface Dot {
  edge: EdgeId;
  /** Por dónde va de la conexión, de 0 a 1. */
  at: number;
  status: 'moving' | 'error' | 'ok';
}

export interface Frame {
  camera: Camera;
  dots: Dot[];
  nodes: Partial<Record<NodeId, Mark>>;
  edges: Partial<Record<EdgeId, Mark>>;
  queued: Partial<Record<NodeId, number>>;
  /** Intentos fallidos de la Lambda, de 0 a 3. */
  attempts: number;
  /** El contenido del mensaje: oculto (0) o a la vista (1), y si ya está corregido. */
  body: { open: number; fixed: boolean; pressed: boolean };
  logs: number;
  /** El tráfico de fondo, de 0 a 1. */
  ambient: number;
  /** Cuánto se apaga lo que no es del recorrido, de 0 a 1. */
  focus: number;
  /** El marco de «tu equipo», de 0 (sin dibujar) a 1 (cerrado). */
  frame: number;
}

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
/** Cuánto se ha avanzado de `a` a `b`, de 0 a 1. */
export const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (v: number) => v * v * (3 - 2 * v);
const mix = (a: number, b: number, v: number) => a + (b - a) * v;

/** La cámara, por posiciones clave: [t, x, y, ancho, inclinación]. */
const CAMERA: readonly (readonly [number, number, number, number, number])[] = [
  [0, 800, 165, 1500, 1],
  [1, 260, 190, 900, 0],
  [1.3, 330, 190, 840, 0],
  [1.75, 535, 200, 880, 0],
  [2.2, 745, -30, 520, 0],
  [2.85, 745, -30, 520, 0],
  [3.12, 905, 0, 680, 0],
  [3.75, 905, 0, 680, 0],
  [4.1, 800, -20, 620, 0],
  [4.36, 800, -20, 620, 0],
  [4.7, 1070, 0, 840, 0],
  [4.9, 1070, 0, 840, 0],
  [5.35, 745, 175, 1720, 0],
  [END, 745, 175, 1720, 0],
];

export function cameraAt(t: number): Camera {
  const time = clamp(t, 0, END);
  const next = Math.max(
    1,
    CAMERA.findIndex(([at]) => at >= time),
  );
  const a = CAMERA[next - 1]!;
  const b = CAMERA[next]!;
  const v = ease(span(time, a[0], b[0]));
  return {
    x: mix(a[1], b[1], v),
    y: mix(a[2], b[2], v),
    span: mix(a[3], b[3], v),
    tilt: mix(a[4], b[4], v),
  };
}

/** Los tres intentos: cada uno va a la Lambda, falla y vuelve a la cola. */
const TRIES = [3.14, 3.25, 3.36] as const;
const TRY = { arrive: 0.05, fail: 0.07, back: 0.1 };
const GIVE_UP = [3.48, 3.6] as const;
const RESEND = { open: 4.08, press: 4.3, go: 4.36, charged: 4.48, store: 4.55, done: 4.7 };

export function frameAt(time: number): Frame {
  const t = clamp(time, 0, END);
  const f: Frame = {
    camera: cameraAt(t),
    dots: [],
    nodes: {},
    edges: {},
    queued: {},
    attempts: 0,
    body: { open: 0, fixed: false, pressed: false },
    logs: 0,
    ambient: Math.max(1 - span(t, 0.3, 0.9), span(t, 5.3, 5.7)),
    focus: span(t, 2.1, 2.35) * (1 - span(t, 4.95, 5.3)),
    frame: ease(span(t, 5.15, 5.6)),
  };
  const travel = (edge: EdgeId, a: number, b: number, status: Dot['status'] = 'moving') => {
    if (t > a && t < b) {
      f.dots.push({ edge, at: ease(span(t, a, b)), status });
      f.edges[edge] = 'active';
    } else if (t >= b) f.edges[edge] = 'ok';
  };

  // 1. Sale: del servicio al tópico, y del tópico a las tres colas a la vez.
  if (t > 1) f.nodes.api = t < 1.45 ? 'active' : 'ok';
  travel('publish', 1.15, 1.45);
  if (t >= 1.45) f.nodes.topic = t < 1.6 ? 'active' : 'ok';
  travel('toBilling', 1.55, 1.85);
  travel('toStock', 1.55, 1.85);
  travel('toMail', 1.55, 1.85);
  // Las otras dos copias siguen su camino sin más.
  travel('reserve', 2, 2.3);
  travel('notify', 2, 2.3);
  travel('update', 2.35, 2.6);
  f.queued.stock = t >= 1.85 && t < 2 ? 1 : 0;
  f.queued.mail = f.queued.stock;
  if (t >= 2) f.nodes.stock = f.nodes.mail = 'ok';
  if (t >= 2.3) f.nodes.reserve = f.nodes.notify = 'ok';
  if (t >= 2.6) f.nodes.inventory = 'ok';

  // 2. Espera: el mensaje está en la cola y se ve lo que lleva dentro.
  if (t >= 1.85) f.nodes.billing = t < TRIES[0] ? 'active' : 'ok';
  f.queued.billing = t >= 1.85 && t < GIVE_UP[0] ? 1 : 0;
  f.body.open = ease(span(t, 2.2, 2.4) * (1 - span(t, 2.9, 3.05)));

  // 3. Falla: tres intentos y a la DLQ.
  for (const start of TRIES) {
    if (t <= start) break;
    const local = t - start;
    if (local < TRY.arrive) {
      f.dots.push({ edge: 'charge', at: ease(local / TRY.arrive), status: 'moving' });
      f.edges.charge = 'active';
      f.nodes.charge = f.attempts > 0 ? 'error' : 'idle';
      continue;
    }
    f.attempts += 1;
    f.nodes.charge = 'error';
    f.edges.charge = 'error';
    if (local < TRY.back)
      f.dots.push({
        edge: 'charge',
        at: 1 - ease(span(local, TRY.fail, TRY.back)),
        status: 'error',
      });
  }
  f.logs = f.attempts;
  if (t > GIVE_UP[0]) {
    if (t < GIVE_UP[1])
      f.dots.push({ edge: 'giveUp', at: ease(span(t, ...GIVE_UP)), status: 'error' });
    else f.nodes.dlq = 'error';
    f.edges.giveUp = 'error';
    f.queued.dlq = t >= GIVE_UP[1] ? 1 : 0;
  }

  // 4. Llega: se corrige, se envía otra vez a la cola y esta vez sí.
  if (t > RESEND.open) {
    f.body = {
      open: ease(span(t, RESEND.open, 4.2) * (1 - span(t, RESEND.go, 4.44))),
      fixed: true,
      pressed: t >= RESEND.press,
    };
  }
  if (t >= RESEND.press) {
    f.logs = 0;
    f.queued.billing = t < RESEND.go ? 1 : 0;
    f.nodes.charge = t < RESEND.charged ? 'idle' : t < RESEND.store ? 'active' : 'ok';
    f.attempts = 0;
    f.edges.charge = 'idle';
    travel('charge', RESEND.go, RESEND.charged, 'ok');
    travel('invoice', RESEND.store, RESEND.done, 'ok');
    if (t >= RESEND.done) f.nodes.invoices = 'ok';
  }
  return f;
}
