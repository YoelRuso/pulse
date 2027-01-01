import type { Graph, GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import urbanmove from '../simulation/fixtures/urbanmove.json' with { type: 'json' };
import { columnRooms, DLQ_COLOR, litReach, QUEUE_COLOR, TOPIC_COLORS } from './busLayout.js';
import { canvasRouting, type CanvasRect } from './canvasRoutes.js';
import type { Route } from './edgePath.js';
import { eventLayout } from './eventLayout.js';
import { BUS_ID, eventMembership } from './eventMap.js';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

const node = (id: string, kind: GraphNode['kind'], group?: string): GraphNode => ({
  id,
  kind,
  label: id,
  ...(group ? { group } : {}),
  ...(id.endsWith('-dlq') ? { dlq: true } : {}),
});
const graphOf = (nodes: GraphNode[], edges: [string, string][]): Graph => ({
  nodes,
  edges: edges.map(([source, target]) => ({
    id: `${source}>${target}`,
    source,
    target,
    origin: 'discovered',
  })),
});

/** Varias colas por servicio, cada una con su DLQ, colas sin lector y envíos sin tópico. */
const DENSE = graphOf(
  [
    node('reservas', 'container', 'Reservas'),
    node('disponibilidad', 'container', 'Reservas'),
    node('viajes', 'container', 'Viajes'),
    node('pagos', 'container', 'Pagos'),
    node('auditoria', 'lambda', 'Plataforma'),
    node('cron', 'schedule', 'Plataforma'),
    node('default', 'eventbus'),
    ...['t1', 't2', 't3'].map((id) => node(id, 'topic')),
    ...['disp-a', 'disp-b', 'disp-c', 'pagos-q', 'viajes-q', 'suelta', 'cierre'].flatMap((id) => [
      node(id, 'queue'),
      node(`${id}-dlq`, 'queue'),
    ]),
  ],
  [
    ['reservas', 't1'],
    ['disponibilidad', 't1'],
    ['viajes', 't2'],
    ['pagos', 't3'],
    ['default', 't3'],
    ['t1', 'disp-a'],
    ['t2', 'disp-b'],
    ['t1', 'disp-c'],
    ['t3', 'disp-c'],
    ['t1', 'pagos-q'],
    ['t2', 'pagos-q'],
    ['t3', 'viajes-q'],
    ['t1', 'suelta'],
    ['t2', 'suelta'],
    ['t2', 'auditoria'],
    ['t2', 'pagos'],
    ['cron', 'cierre'],
    ['auditoria', 'pagos-q-dlq'],
    ['disp-a', 'disponibilidad'],
    ['disp-b', 'disponibilidad'],
    ['disp-c', 'disponibilidad'],
    ['pagos-q', 'pagos'],
    ['viajes-q', 'viajes'],
    ...['disp-a', 'disp-b', 'disp-c', 'pagos-q', 'viajes-q', 'suelta', 'cierre'].map(
      (id): [string, string] => [id, `${id}-dlq`],
    ),
  ],
);
/** Sin saber quién lee nada: todas las colas sueltas. */
const ORPHANS = graphOf(
  [
    node('t', 'topic'),
    ...Array.from({ length: 14 }, (_, i) => node(`q${i}`, 'queue')),
    node('s', 'container', 'Uno'),
  ],
  [['s', 't'], ...Array.from({ length: 14 }, (_, i): [string, string] => ['t', `q${i}`])],
);

/** Como la ingesta de UrbanMove: una función que lee una cola de cada tópico. */
const INGEST = (() => {
  const ids = Array.from({ length: 9 }, (_, i) => i);
  return graphOf(
    [
      node('ingesta', 'lambda', 'Datos'),
      node('vecino', 'container', 'Datos'),
      ...ids.flatMap((i) => [
        node(`t${i}`, 'topic'),
        node(`q${i}`, 'queue'),
        node(`q${i}-dlq`, 'queue'),
      ]),
      node('v1', 'queue'),
      node('v2', 'queue'),
    ],
    [
      ...ids.flatMap((i): [string, string][] => [
        [`t${i}`, `q${i}`],
        [`q${i}`, 'ingesta'],
        [`q${i}`, `q${i}-dlq`],
      ]),
      ['vecino', 't0'],
      ['t1', 'v1'],
      ['t2', 'v2'],
      ['v1', 'vecino'],
      ['v2', 'vecino'],
    ],
  );
})();

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const segments = (route: Route) =>
  route.slice(1).map((p, i) => {
    const q = route[i]!;
    return {
      x: Math.min(p.x, q.x),
      y: Math.min(p.y, q.y),
      width: Math.abs(p.x - q.x),
      height: Math.abs(p.y - q.y),
    };
  });

const rectsOf = (graph: Graph) => {
  const { groups, positions, bus } = eventLayout(graph, false);
  const nodes: CanvasRect[] = [
    ...groups.map((g) => ({
      id: g.id,
      type: g.id === BUS_ID ? 'busframe' : 'domain',
      position: { x: g.x, y: g.y },
      width: g.width,
      height: g.height,
    })),
    ...Object.entries(positions).map(([id, position]) => ({
      id,
      type: bus!.items[id] ? 'busitem' : 'resource',
      position,
      width: bus!.items[id]?.width ?? NODE_WIDTH,
      height: bus!.items[id]?.height ?? NODE_HEIGHT,
    })),
  ];
  return nodes;
};

describe.each([
  ['UrbanMove', urbanmove.graph as Graph],
  ['varias colas por servicio', DENSE],
  ['colas sin lector', ORPHANS],
  ['una cola de cada tópico para la misma función', INGEST],
])('bus desplegado con %s', (_name, graph) => {
  const layout = eventLayout(graph, false);
  const bus = layout.bus!;
  const placed = rectsOf(graph)
    .filter((n) => n.type === 'busitem' || n.type === 'resource')
    .map((n) => ({ id: n.id, ...n.position, width: n.width!, height: n.height! }));

  it('enseña cada tópico y cada cola, dentro del marco y sin que nada se monte', () => {
    const inside = [...eventMembership(graph)].filter(([, [box]]) => box === BUS_ID);
    expect(Object.keys(bus.items).sort()).toEqual(inside.map(([id]) => id).sort());
    for (const [id, i] of Object.entries(bus.items)) {
      expect(i.x, id).toBeGreaterThan(bus.x);
      expect(i.x + i.width, id).toBeLessThan(bus.x + bus.width);
      expect(i.y, id).toBeGreaterThan(0);
      expect(i.y + i.height, id).toBeLessThan(bus.height);
    }
    placed.forEach((a, i) => {
      for (const b of placed.slice(i + 1)) expect(overlap(a, b), `${a.id} y ${b.id}`).toBe(false);
    });
  });

  it('al desplegarlo, lo de fuera no cambia de columna', () => {
    const folded = eventLayout(graph, true).positions;
    for (const [id, p] of Object.entries(folded)) {
      expect(layout.positions[id]!.x, id).toBe(p.x);
      // Lo de arriba tampoco se mueve en vertical.
      if (p.y < 0) expect(layout.positions[id]!.y, id).toBe(p.y);
    }
  });

  it('las flechas solo tocan sus dos extremos', () => {
    for (const [id, route] of Object.entries(bus.fixed.routes)) {
      const edge = graph.edges.find((e) => e.id === id)!;
      for (const p of placed) {
        if (p.id === edge.source || p.id === edge.target) continue;
        for (const s of segments(route)) expect(overlap(s, p), `${id} pisa ${p.id}`).toBe(false);
      }
    }
  });

  it('dos flechas verticales no van pegadas', () => {
    const verticals = Object.entries(bus.fixed.routes).flatMap(([id, route]) =>
      segments(route)
        .filter((s) => s.height > 0)
        .map((s) => ({ id, ...s })),
    );
    verticals.forEach((a, i) => {
      for (const b of verticals.slice(i + 1)) {
        if (a.id === b.id || a.y + a.height <= b.y || b.y + b.height <= a.y) continue;
        expect(Math.abs(a.x - b.x), `${a.id} y ${b.id}`).toBeGreaterThanOrEqual(6);
      }
    });
  });

  it('todas las conexiones que tocan el bus tienen ruta y color', () => {
    const members = eventMembership(graph);
    const { routes } = canvasRouting(graph.edges, rectsOf(graph), {}, members, {}, layout.fixed);
    for (const e of graph.edges) {
      expect(routes[e.id], e.id).toBeDefined();
      const touches = bus.items[e.source] ?? bus.items[e.target];
      expect(bus.tints[e.id] !== undefined, e.id).toBe(touches !== undefined);
    }
  });
});

describe('quien lee una cola de cada tópico', () => {
  const layout = eventLayout(INGEST, false);
  const bus = layout.bus!;
  const into = Object.entries(bus.fixed.routes).filter(([id]) => /^t\d>q\d$/.test(id));

  it('sus líneas bajan separadas y ninguna corta a otra al entrar en su cola', () => {
    const xs = into.map(([, route]) => route[1]!.x).sort((a, b) => a - b);
    expect(xs).toHaveLength(9);
    xs.slice(1).forEach((x, i) => expect(x - xs[i]!).toBeGreaterThanOrEqual(12));
    for (const [id, route] of into) {
      const [, , turn, end] = route;
      if (!end) continue;
      for (const [other, down] of into) {
        if (other === id) continue;
        const [from, to] = [down[1]!, down[2]!];
        const crosses =
          from.x > turn!.x &&
          from.x < end.x &&
          turn!.y > Math.min(from.y, to.y) &&
          turn!.y < Math.max(from.y, to.y);
        expect(crosses, `${id} corta ${other}`).toBe(false);
      }
    }
  });

  it('las que van de las colas a la función tampoco se juntan', () => {
    const reads = Object.entries(bus.fixed.routes).filter(([id]) => /^q\d>ingesta$/.test(id));
    const gaps = (xs: number[]) =>
      xs.sort((a, b) => a - b).flatMap((x, i, all) => (i === 0 ? [] : [x - all[i - 1]!]));
    expect(Math.min(...gaps(reads.map(([, r]) => r.at(-1)!.x)))).toBeGreaterThanOrEqual(12);
    const aisles = reads.filter(([, r]) => r.length > 2).map(([, r]) => r[1]!.x);
    expect(aisles).toHaveLength(8);
    expect(Math.min(...gaps(aisles))).toBeGreaterThanOrEqual(9);
  });

  it('cada tópico tiene su color, y ninguno es el de otra cosa', () => {
    expect(new Set(bus.lanes.map((l) => l.color)).size).toBe(9);
    expect(new Set([...TOPIC_COLORS, QUEUE_COLOR, DLQ_COLOR, '#8b95a3']).size).toBe(
      TOPIC_COLORS.length + 3,
    );
  });

  it('la flecha del bus plegado no tacha el nombre de su zona', () => {
    const { groups, positions } = eventLayout(INGEST, true);
    const zone = groups.find((g) => g.label === 'Datos')!;
    const first = Math.min(positions['ingesta']!.x, positions['vecino']!.x);
    expect(zone.x + zone.labelLeft!).toBeGreaterThan(first + NODE_WIDTH / 2 + 22);
  });

  it('solo se ensancha la columna que lo necesita', () => {
    const rooms = columnRooms(INGEST, new Set(['ingesta', 'vecino']), 258);
    expect(rooms.get('ingesta')!.left).toBeGreaterThan(80);
    expect(rooms.has('vecino')).toBe(false);
  });
});

/** Lectores de nueve colas, juntos en una zona, que también publican, escuchan o comparten cola. */
const readers = (count: number, extra: [string, string][] = []) => {
  const nine = Array.from({ length: 9 }, (_, i) => i);
  const names = ['a', 'b', 'c'].slice(0, count);
  return graphOf(
    [
      node('otro', 'container', 'Otra'),
      ...names.map((id) => node(id, 'lambda', 'Datos')),
      ...nine.map((i) => node(`t${i}`, 'topic')),
      ...names.flatMap((id) => nine.map((i) => node(`${id}q${i}`, 'queue'))),
    ],
    [
      ['otro', 't0'],
      ...names.flatMap((id) =>
        nine.flatMap((i): [string, string][] => [
          [`t${i}`, `${id}q${i}`],
          [`${id}q${i}`, id],
        ]),
      ),
      ...extra,
    ],
  );
};

describe.each([
  [
    'uno que además publica',
    readers(1, [
      ['a', 't0'],
      ['a', 't4'],
    ]),
  ],
  ['uno que además escucha sin cola', readers(1, [['t3', 'a']])],
  [
    'uno con dos tópicos en la misma cola',
    readers(1, [
      ['t5', 'aq0'],
      ['t7', 'aq4'],
    ]),
  ],
  ['dos juntos', readers(2)],
  [
    'tres juntos que publican y escuchan',
    readers(3, [
      ['a', 't1'],
      ['b', 't2'],
      ['t6', 'b'],
      ['c', 't8'],
    ]),
  ],
])('lectores de muchas colas: %s', (_name, graph) => {
  // Con la zona a cada lado del bus.
  const flipped: Graph = { ...graph, nodes: [...graph.nodes].reverse() };
  it.each([graph, flipped])('nada se junta, se corta ni se sale del marco', (g) => {
    const bus = eventLayout(g, false).bus!;
    const topics = new Set(bus.lanes.map((l) => l.id));
    const all = Object.entries(bus.fixed.routes).map(([id, route]) => ({
      id,
      // El tramo por la línea de su tópico no cuenta: cruzarlo es lo normal en el plano.
      parts: segments(topics.has(id.split('>')[0]!) ? route.slice(1) : route),
    }));
    for (const [i, a] of all.entries()) {
      for (const s of a.parts) {
        expect(s.x, a.id).toBeGreaterThan(bus.x);
        expect(s.x + s.width, a.id).toBeLessThan(bus.x + bus.width);
      }
      for (const b of all.slice(i + 1)) {
        for (const s of a.parts) {
          for (const t of b.parts) {
            const name = `${a.id} y ${b.id}`;
            if (s.height > 0 && t.height > 0) {
              if (s.y + s.height <= t.y || t.y + t.height <= s.y) continue;
              expect(Math.abs(s.x - t.x), name).toBeGreaterThanOrEqual(6);
            } else {
              const crossed =
                s.x < t.x + t.width &&
                t.x < s.x + s.width &&
                s.y < t.y + t.height &&
                t.y < s.y + s.height;
              expect(crossed, name).toBe(false);
            }
          }
        }
      }
    }
  });
});

describe('openBus', () => {
  const { bus } = eventLayout(DENSE, false);

  it('cada tópico tiene su color, y su línea llega hasta su última conexión', () => {
    const colors = bus!.lanes.map((l) => l.color);
    expect(new Set(colors).size).toBe(4);
    for (const lane of bus!.lanes) {
      expect(TOPIC_COLORS).toContain(lane.color);
      expect(lane.x2).toBe(Math.max(...lane.taps.map((t) => t.x)));
    }
  });

  it('una cola sin lector va marcada; la que recibe de una programación, en su columna', () => {
    expect(bus!.items['suelta']!.orphan).toBe(true);
    expect(bus!.items['pagos-q']!.orphan).toBe(false);
    const route = bus!.fixed.routes['cron>cierre']!;
    expect(route).toHaveLength(2);
    expect(route[0]!.x).toBe(route[1]!.x);
  });

  it('cada DLQ queda pegada a su cola', () => {
    const queue = bus!.items['disp-a']!;
    const dlq = bus!.items['disp-a-dlq']!;
    expect(dlq.x + dlq.width).toBe(queue.x + queue.width);
    expect(Math.abs(dlq.y - queue.y)).toBeLessThan(60);
  });

  it('sin colas ni quien publique no falla', () => {
    const lonely = eventLayout(graphOf([node('t', 'topic')], []), false);
    expect(lonely.bus!.lanes).toHaveLength(1);
    expect(lonely.bus!.lanes[0]!.taps).toEqual([]);
  });

  it('un servicio y una cola que se escriben y se leen a la vez no lo bloquean', () => {
    const loop = eventLayout(
      graphOf(
        [node('s', 'container'), node('q', 'queue')],
        [
          ['s', 'q'],
          ['q', 's'],
        ],
      ),
      false,
    );
    expect(loop.bus!.items['q']!.orphan).toBe(false);
  });

  /** Un servicio a cada lado del bus, muchas colas y muchos tópicos para el mismo, y reglas de buses. */
  const names = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${prefix}${i}`);
  const CROWDED = graphOf(
    [
      node('s', 'container', 'Uno'),
      node('vecino', 'container', 'Uno'),
      node('otro', 'container', 'Dos'),
      ...names('t', 6).map((id) => node(id, 'topic')),
      ...names('e', 2).map((id) => node(id, 'eventbus')),
      ...[...names('q', 9), 'qv'].map((id) => node(id, 'queue')),
    ],
    [
      ...names('t', 6).flatMap((t): [string, string][] => [
        ['s', t],
        ['vecino', t],
        ['otro', t],
        ['e0', t],
        ['e1', t],
        [t, 'q8'],
      ]),
      ...names('q', 9).flatMap((q): [string, string][] => [
        ['t0', q],
        [q, 's'],
      ]),
      ['t1', 'qv'],
      ['qv', 'vecino'],
    ].filter((e, i, all): e is [string, string] => all.findIndex((o) => `${o}` === `${e}`) === i),
  );

  it('con muchas flechas por el mismo pasillo se juntan, pero no se montan ni pisan nada', () => {
    const { bus: crowded, positions } = eventLayout(CROWDED, false);
    const verticals = Object.entries(crowded!.fixed.routes).flatMap(([id, route]) =>
      segments(route)
        .filter((s) => s.height > 0)
        .map((s) => ({ id, ...s })),
    );
    expect(verticals.length).toBeGreaterThan(50);
    verticals.forEach((a, i) => {
      for (const b of verticals.slice(i + 1)) {
        if (a.id === b.id || a.y + a.height <= b.y || b.y + b.height <= a.y) continue;
        expect(Math.abs(a.x - b.x), `${a.id} y ${b.id}`).toBeGreaterThanOrEqual(1);
      }
    });
    for (const [id, route] of Object.entries(crowded!.fixed.routes)) {
      const edge = CROWDED.edges.find((e) => e.id === id)!;
      for (const [other, item] of Object.entries(crowded!.items)) {
        if (other === edge.source || other === edge.target) continue;
        for (const s of segments(route)) {
          expect(overlap(s, item), `${id} pisa ${other}`).toBe(false);
        }
      }
      expect(positions[edge.source]).toBeDefined();
    }
  });

  it('los puntos de una línea no se repiten', () => {
    const facing = graphOf(
      [node('a', 'container', 'A'), node('b', 'container', 'B'), node('t', 'topic')],
      [
        ['a', 't'],
        ['b', 't'],
      ],
    );
    for (const graph of [facing, CROWDED, DENSE]) {
      for (const { taps } of eventLayout(graph, false).bus!.lanes) {
        expect(new Set(taps.map((t) => t.x)).size).toBe(taps.length);
      }
    }
  });

  it('una DLQ que no va pegada a su cola sigue siendo una DLQ', () => {
    const { bus: chained } = eventLayout(
      graphOf(
        [node('t', 'topic'), node('q', 'queue'), node('q-dlq', 'queue'), node('q-2-dlq', 'queue')],
        [
          ['t', 'q'],
          ['q', 'q-dlq'],
          ['q-dlq', 'q-2-dlq'],
        ],
      ),
      false,
    );
    expect(chained!.items['q-2-dlq']).toMatchObject({ role: 'queue', dlq: true, orphan: false });
    expect(chained!.items['q-2-dlq']!.color).toBe(chained!.items['q-dlq']!.color);
  });

  it('la línea se enciende solo hasta la última conexión del camino', () => {
    const lane = bus!.lanes.find((l) => l.id === 't1')!;
    const idle = { path: null, completed: [], inFlight: null, focus: null };
    expect(litReach(idle, lane)).toBe(lane.x2);
    const focus = { nodes: new Set(['t1']), edges: new Set(['reservas>t1']) };
    const tap = lane.taps.find((t) => t.keys.includes('reservas>t1'))!;
    expect(litReach({ ...idle, focus }, lane)).toBe(tap.x);
    expect(tap.x).toBeLessThan(lane.x2);
    const other = { nodes: new Set<string>(), edges: new Set<string>() };
    expect(litReach({ ...idle, focus: other }, lane)).toBe(lane.x1);
  });
});
