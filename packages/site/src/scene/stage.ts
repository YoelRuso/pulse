// Pinta un fotograma del guion en SVG. Se monta una vez y luego solo cambian atributos: con el
// scroll llegan sesenta fotogramas por segundo.
import type { SceneText } from '../content/types.js';
import type { Dot, Frame, Mark } from './script.js';
import {
  EDGES,
  edgePath,
  labelOf,
  NODE_H,
  NODE_W,
  NODES,
  type EdgeId,
  type Kind,
  type NodeId,
} from './world.js';

const NS = 'http://www.w3.org/2000/svg';

/** Los trazos de `KindIcon.tsx`, en el lienzo de Pulse. */
const ICONS: Record<Kind, string> = {
  container:
    '<path d="M10 2.5l6.5 3.75v7.5L10 17.5l-6.5-3.75v-7.5z"/><path d="M3.5 6.25L10 10l6.5-3.75M10 10v7.5"/>',
  topic:
    '<circle cx="10" cy="10" r="1.6" fill="currentColor"/><path d="M6.5 6.5a5 5 0 000 7M13.5 6.5a5 5 0 010 7M4 4a8.5 8.5 0 000 12M16 4a8.5 8.5 0 010 12"/>',
  queue:
    '<rect x="2.5" y="6.5" width="3.5" height="7" rx=".8"/><rect x="8.25" y="6.5" width="3.5" height="7" rx=".8"/><rect x="14" y="6.5" width="3.5" height="7" rx=".8"/>',
  lambda: '<path d="M5 3.5h2.5l7 13M10.5 9L6 16.5"/>',
  bucket:
    '<ellipse cx="10" cy="5" rx="6.5" ry="2"/><path d="M3.5 5l1.6 10.2c.2 1.3 2.4 2.3 4.9 2.3s4.7-1 4.9-2.3L16.5 5"/>',
  schedule: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.8 1.8"/>',
};
const KIND_NAMES: Record<Kind, string> = {
  container: 'Spring Boot',
  topic: 'SNS',
  queue: 'SQS',
  lambda: 'Lambda',
  bucket: 'S3',
  schedule: 'Scheduler',
};

/** Los caminos del tráfico de fondo, cada uno con su desfase en segundos. */
const ROUTES: readonly { edges: readonly EdgeId[]; delay: number }[] = [
  { edges: ['publish', 'toStock', 'reserve', 'update'], delay: 0 },
  { edges: ['publish', 'toMail', 'notify'], delay: 1.7 },
  { edges: ['publish', 'toBilling', 'charge', 'invoice'], delay: 3.1 },
  { edges: ['nightly', 'report'], delay: 4.4 },
  { edges: ['publish', 'toBilling', 'charge', 'invoice'], delay: 5.2 },
  { edges: ['publish', 'toStock', 'reserve', 'update'], delay: 4 },
  { edges: ['publish', 'toMail', 'notify'], delay: 5.6 },
];
const SPEED = 260;
const LOOP = 6.4;
const TRAIL = 7;
/** Puntos de cada mensaje de fondo: la cabeza y su estela. */
const TAIL = 5;

/** Lo que está en el recorrido del mensaje: no se apaga cuando la cámara se centra en él. */
const JOURNEY: ReadonlySet<string> = new Set(['billing', 'charge', 'dlq', 'invoices']);
const JOURNEY_EDGES: ReadonlySet<string> = new Set(['charge', 'giveUp', 'invoice']);

/** El resplandor, uno por color: un degradado de SVG no hereda el de quien lo usa. */
const HALOS = [
  ['moving', '#58a6ff'],
  ['ok', '#57c785'],
  ['error', '#f47067'],
] as const;

const FRAME = { x: -70, y: -250, w: 1630, h: 850, r: 44 };

function el<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number> = {},
  parent?: Element,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  parent?.append(node);
  return node;
}

function text(parent: Element, content: string, x: number, y: number, cls: string) {
  const node = el('text', { x, y, class: cls }, parent);
  node.textContent = content;
  return node;
}

/** Cambia un atributo solo si es otro: escribir el mismo valor también cuesta. */
function set(node: Element, name: string, value: string) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}
const show = (node: Element, opacity: number) => set(node, 'opacity', opacity.toFixed(2));

export function createStage(host: HTMLElement, words: SceneText) {
  const svg = el('svg', { class: 'canvas' }, host);
  const defs = el('defs', {}, svg);
  defs.innerHTML = `
    <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.2" r="1.2" fill="#262d37"/></pattern>
${HALOS.map(([id, color]) => `<radialGradient id="halo-${id}"><stop offset="0" stop-color="${color}" stop-opacity=".42"/><stop offset=".45" stop-color="${color}" stop-opacity=".1"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`).join('')}`;
  const world = el('g', {}, svg);
  el('rect', { x: -2400, y: -1800, width: 6400, height: 4200, fill: 'url(#grid)' }, world);

  const frameBox = el('g', { class: 'frame' }, world);
  const { x, y, w, h, r } = FRAME;
  const outline = el(
    'rect',
    { x, y, width: w, height: h, rx: r, pathLength: 1, class: 'frame-line' },
    frameBox,
  );
  const frameName = text(frameBox, `${words.computer} · localhost`, x + 40, y + 56, 'frame-name');

  const glow = el('circle', { r: 230, class: 'glow' }, world);

  const edges = new Map<EdgeId, { path: SVGPathElement; length: number }>();
  for (const id of Object.keys(EDGES) as EdgeId[]) {
    const path = el('path', { d: edgePath(id), class: 'edge' }, world);
    edges.set(id, { path, length: path.getTotalLength() });
  }

  const ambient = el('g', {}, world);
  const particles = ROUTES.map(() =>
    Array.from({ length: TAIL }, (_, i) =>
      el('circle', { r: 6 - i * 0.8, class: i === 0 ? 'particle' : 'particle tail' }, ambient),
    ),
  );

  const sides: SVGRectElement[] = [];
  const nodes = new Map<
    NodeId,
    { box: SVGGElement; badge?: SVGGElement; count?: SVGTextElement }
  >();
  for (const id of Object.keys(NODES) as NodeId[]) {
    const node = NODES[id];
    const box = el(
      'g',
      { transform: `translate(${node.x} ${node.y})`, class: `node ${node.kind}` },
      world,
    );
    el(
      'rect',
      { x: -5, y: -5, width: NODE_W + 10, height: NODE_H + 10, rx: 13, class: 'ring' },
      box,
    );
    const side = el('rect', { width: NODE_W, height: NODE_H, rx: 9, class: 'side' }, box);
    sides.push(side);
    el('rect', { width: NODE_W, height: NODE_H, rx: 9, class: 'box' }, box);
    el(
      'path',
      { d: `M9 0H4.5Q0 0 0 9V${NODE_H - 9}Q0 ${NODE_H} 4.5 ${NODE_H}H4.5V0z`, class: 'stripe' },
      box,
    );
    el('rect', { x: 15, y: 11, width: 36, height: 36, rx: 7, class: 'tile' }, box);
    el('g', { transform: 'translate(23 19)', class: 'icon' }, box).innerHTML = ICONS[node.kind];
    text(box, labelOf(id, words), 62, 27, node.kind === 'container' ? 'name' : 'name mono');
    text(box, KIND_NAMES[node.kind], 62, 43, 'kind');
    if (node.kind !== 'queue') {
      nodes.set(id, { box });
      continue;
    }
    const badge = el(
      'g',
      { transform: `translate(${NODE_W - 92} ${NODE_H - 9})`, class: 'badge' },
      box,
    );
    el('rect', { width: 82, height: 19, rx: 9.5 }, badge);
    const count = text(badge, '', 41, 13.5, 'mono');
    nodes.set(id, { box, badge, count });
  }

  // El contenido del mensaje, encima de su cola.
  const body = el('g', { transform: 'translate(640 -186)', class: 'card' }, world);
  const bodyBox = el('rect', { width: 250, rx: 12, class: 'card-box' }, body);
  const line = (key: string, value: string, row: number, cls = '') => {
    text(body, `"${key}"`, 22, 36 + row * 24, 'mono key');
    return text(body, value, 128, 36 + row * 24, `mono value ${cls}`);
  };
  line(words.body.order, '4812', 0);
  line(words.body.total, '39.90', 1);
  const card = line(words.body.card, '"05/26"', 2);
  const send = el('g', { transform: 'translate(22 104)', class: 'send' }, body);
  el('rect', { width: 206, height: 34, rx: 8 }, send);
  text(send, words.send, 103, 22, 'send-label');

  // Los logs de la Lambda, debajo de ella.
  const logs = el('g', { transform: 'translate(960 80)', class: 'card' }, world);
  el('rect', { width: 290, height: 108, rx: 12, class: 'card-box' }, logs);
  const lines = [1, 2, 3].map((n) => {
    const row = el('g', { transform: `translate(20 ${n * 26 + 6})` }, logs);
    text(row, `${words.attempt} ${n}`, 0, 0, 'mono key');
    text(row, `✕ ${words.error}`, 106, 0, 'mono failed');
    return row;
  });

  const dots = Array.from({ length: 3 * TRAIL }, (_, i) =>
    el('circle', { r: (6.5 * (1 - (i % TRAIL) / (TRAIL + 2))).toFixed(2), class: 'dot' }, world),
  );

  const pointOn = (id: EdgeId, at: number) => {
    const edge = edges.get(id)!;
    return edge.path.getPointAtLength(edge.length * at);
  };

  function drawDots(list: readonly Dot[], unfocused: number) {
    dots.forEach((node, i) => {
      const dot = list[Math.floor(i / TRAIL)];
      if (!dot) return show(node, 0);
      const step = i % TRAIL;
      const length = edges.get(dot.edge)!.length;
      const at = Math.max(0, dot.at - (step * 7) / length);
      const p = pointOn(dot.edge, at);
      set(node, 'cx', p.x.toFixed(1));
      set(node, 'cy', p.y.toFixed(1));
      set(node, 'class', `dot ${dot.status}`);
      show(node, (1 - step / TRAIL) * (JOURNEY_EDGES.has(dot.edge) ? 1 : unfocused));
    });
  }

  function drawAmbient(amount: number, seconds: number) {
    show(ambient, amount);
    if (amount === 0) return;
    particles.forEach((circles, i) => {
      const route = ROUTES[i]!;
      const ahead = ((seconds + route.delay) % LOOP) * SPEED;
      circles.forEach((node, step) => {
        const p = pointAlong(route.edges, ahead - step * 11);
        if (!p) return show(node, 0);
        set(node, 'cx', p.x.toFixed(1));
        set(node, 'cy', p.y.toFixed(1));
        show(node, 1 - step / TAIL);
      });
    });
  }

  /** El punto a `distance` del principio de un camino, o nada si ahí hay un recurso o se acabó. */
  function pointAlong(route: readonly EdgeId[], distance: number) {
    let left = distance;
    for (const id of route) {
      if (left < 0) return null;
      const { length } = edges.get(id)!;
      if (left <= length) return pointOn(id, left / length);
      // Entre conexión y conexión cruza el recurso, por detrás de él.
      left -= length + NODE_W;
    }
    return null;
  }

  /** Dónde brilla el fondo: en el mensaje si se mueve o, si no, en el recurso que lo tiene. */
  function drawGlow(f: Frame) {
    const main = f.dots.find((d) => JOURNEY_EDGES.has(d.edge) || d.edge === 'publish') ?? f.dots[0];
    const holder =
      f.nodes.charge === 'active'
        ? 'charge'
        : (['invoices', 'dlq', 'billing', 'topic', 'api'] as const).find(
            (id) => f.nodes[id] !== undefined,
          );
    const status: Mark | Dot['status'] = main?.status ?? (holder && f.nodes[holder]) ?? 'idle';
    set(glow, 'class', `glow ${status}`);
    show(glow, holder || main ? 1 - f.frame : 0);
    if (main) {
      const p = pointOn(main.edge, main.at);
      set(glow, 'cx', p.x.toFixed(1));
      set(glow, 'cy', p.y.toFixed(1));
    } else if (holder) {
      set(glow, 'cx', String(NODES[holder].x + NODE_W / 2));
      set(glow, 'cy', String(NODES[holder].y + NODE_H / 2));
    }
  }

  return function draw(f: Frame, seconds: number) {
    const width = host.clientWidth;
    const height = host.clientHeight;
    const wide = width >= 900;
    const { tilt } = f.camera;
    // En ancho, el texto va a la izquierda y la escena ocupa el resto; en estrecho, encima.
    const room = wide ? width * (0.58 + 0.34 * tilt) : width * 0.94;
    // En un móvil la arquitectura entera sería ilegible: solo se aleja del todo al final.
    const span = wide ? f.camera.span : Math.min(f.camera.span, 620 + 160 * tilt + 1130 * f.frame);
    const zoom = Math.min(room / span, 1.5);
    const cx = width * (wide ? 0.7 + 0.04 * tilt : 0.5);
    const cy = height * (wide ? 0.5 : 0.31);
    set(
      world,
      'transform',
      `translate(${cx.toFixed(2)} ${cy.toFixed(2)}) scale(${zoom.toFixed(4)}) translate(${(-f.camera.x).toFixed(2)} ${(-f.camera.y).toFixed(2)})`,
    );
    svg.style.transformOrigin = `${cx}px ${cy}px`;
    svg.style.transform =
      tilt > 0.001
        ? `perspective(1500px) rotateX(${(48 * tilt).toFixed(2)}deg) rotateZ(${(-24 * tilt).toFixed(2)}deg) scale(${(1 + 0.12 * tilt).toFixed(3)})`
        : 'none';

    // Los recursos tienen canto mientras la escena está inclinada.
    for (const side of sides) set(side, 'transform', `translate(${-7 * tilt} ${13 * tilt})`);

    const unfocused = 1 - 0.78 * f.focus;
    for (const [id, { path }] of edges) {
      set(path, 'class', `edge ${f.edges[id] ?? 'idle'}`);
      show(path, JOURNEY_EDGES.has(id) ? 1 : unfocused);
    }
    for (const [id, { box, badge, count }] of nodes) {
      const mark = f.nodes[id] ?? 'idle';
      set(box, 'class', `node ${NODES[id].kind} ${mark}`);
      show(box, JOURNEY.has(id) ? 1 : unfocused);
      if (!badge || !count) continue;
      const queued = f.queued[id] ?? 0;
      const label = `${queued} ${words.queued}`;
      if (count.textContent !== label) count.textContent = label;
      set(badge, 'class', `badge ${queued > 0 ? (id === 'dlq' ? 'alert' : 'some') : ''}`);
    }
    drawDots(f.dots, unfocused);
    drawAmbient(f.ambient, seconds);
    drawGlow(f);

    show(body, f.body.open);
    // Con el botón de enviar es más alta; en los dos casos se apoya en su cola.
    const tall = f.body.fixed ? 156 : 110;
    set(bodyBox, 'height', String(tall));
    set(body, 'transform', `translate(640 ${(-26 - tall + 14 * (1 - f.body.open)).toFixed(1)})`);
    const expires = f.body.fixed ? '"12/28"' : '"05/26"';
    if (card.textContent !== expires) card.textContent = expires;
    set(card, 'class', `mono value ${f.body.fixed ? 'fixed' : ''}`);
    set(send, 'class', `send ${f.body.pressed ? 'pressed' : ''}`);
    show(send, f.body.fixed ? 1 : 0);
    show(logs, f.logs > 0 ? 1 : 0);
    lines.forEach((row, i) => show(row, f.logs > i ? 1 : 0));

    set(outline, 'stroke-dashoffset', (1 - f.frame).toFixed(4));
    show(frameBox, f.frame > 0 ? 1 : 0);
    show(frameName, f.frame);
  };
}
