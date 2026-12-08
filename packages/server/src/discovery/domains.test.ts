// Dominio de cada recurso (ADR 0011): etiquetas, palabras del nombre y prefijo común.
import type { GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import {
  assignDomains,
  commonPrefix,
  domainFromName,
  domainFromTags,
  nameWords,
  originThemes,
  type Tags,
} from './domains.js';

const arn = (service: string, resource: string) =>
  `arn:aws:${service}:eu-west-3:210987654321:${resource}`;

const node = (
  kind: GraphNode['kind'],
  label: string,
  extra: Partial<GraphNode> = {},
): GraphNode => ({
  id: arn(kind === 'topic' ? 'sns' : 'sqs', label),
  kind,
  label,
  ...extra,
});

describe('domainFromTags', () => {
  it('prefiere pulse:domain a domain y a Domain', () => {
    expect(domainFromTags({ Domain: 'c', domain: 'b', 'pulse:domain': 'a' })).toBe('a');
    expect(domainFromTags({ Domain: 'c', domain: 'b' })).toBe('b');
    expect(domainFromTags({ Domain: 'c' })).toBe('c');
  });

  it('recorta los espacios del valor', () => {
    expect(domainFromTags({ domain: '  pagos  ' })).toBe('pagos');
  });

  it('ignora una etiqueta vacía o de solo espacios y pasa a la siguiente', () => {
    expect(domainFromTags({ 'pulse:domain': '   ', domain: 'envios' })).toBe('envios');
    expect(domainFromTags({ domain: '' })).toBeUndefined();
    expect(domainFromTags({ domain: ' \t ' })).toBeUndefined();
  });

  it('devuelve undefined sin etiquetas o sin ninguna clave de dominio', () => {
    expect(domainFromTags(undefined)).toBeUndefined();
    expect(domainFromTags({})).toBeUndefined();
    expect(domainFromTags({ team: 'x' })).toBeUndefined();
  });
});

describe('nameWords', () => {
  it('separa por guion, guion bajo, punto y espacios', () => {
    expect(nameWords('a-b_c.d e')).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('pasa a minúsculas', () => {
    expect(nameWords('Pedidos-DLQ')).toEqual(['pedidos', 'dlq']);
  });

  it('no deja palabras vacías con separadores repetidos, iniciales o finales', () => {
    expect(nameWords('--a__b..  c-')).toEqual(['a', 'b', 'c']);
    expect(nameWords('')).toEqual([]);
    expect(nameWords('-_.')).toEqual([]);
  });
});

describe('commonPrefix', () => {
  it('devuelve la primera palabra si todos los nombres empiezan por ella', () => {
    expect(commonPrefix(['demo-orders', 'demo-orders-queue', 'Demo_receipts'])).toBe('demo');
  });

  it('devuelve undefined si alguno no empieza por ella', () => {
    expect(commonPrefix(['demo-orders', 'demo-queue', 'otro-queue'])).toBeUndefined();
  });

  it('devuelve undefined con un solo nombre o sin nombres', () => {
    expect(commonPrefix(['demo-orders'])).toBeUndefined();
    expect(commonPrefix([])).toBeUndefined();
  });

  it('los nombres de una sola palabra no cuentan, pero hacen falta dos compuestos', () => {
    expect(commonPrefix(['demo-orders', 'demo-queue', 'default'])).toBe('demo');
    expect(commonPrefix(['demo-orders', 'default'])).toBeUndefined();
  });
});

describe('domainFromName', () => {
  it('quita el prefijo solo si es la primera palabra', () => {
    expect(domainFromName('demo-orders-queue', 'demo')).toBe('orders');
    expect(domainFromName('orders-demo-queue', 'demo')).toBe('orders');
  });

  it('sin prefijo usa la primera palabra', () => {
    expect(domainFromName('Reservas_events', undefined)).toBe('reservas');
  });

  it('si el nombre no empieza por el prefijo no lo toca', () => {
    expect(domainFromName('otro-orders', 'demo')).toBe('otro');
  });

  it('devuelve undefined si el nombre no tiene palabras o solo es el prefijo', () => {
    expect(domainFromName('---', undefined)).toBeUndefined();
    expect(domainFromName('demo', 'demo')).toBeUndefined();
  });
});

describe('assignDomains', () => {
  const noTags = new Map<string, Tags>();
  const pairs = (nodes: readonly GraphNode[]) =>
    nodes.map((n) => [n.label, n.group, n.groupSource]);

  it('agrupa por la primera palabra los nombres reales de un proyecto sin etiquetas', () => {
    const nodes = [
      node('queue', 'reservations-events-dlq'),
      node('queue', 'reservations-events-consumer'),
      node('queue', 'disponibilidad-reservas-dlq'),
      node('queue', 'disponibilidad-reservas-queue'),
      node('queue', 'disponibilidad-viajes-queue'),
      node('queue', 'inventario-adquisiciones-queue'),
      node('queue', 'prueba-viajes-queue'),
      node('topic', 'reservations-events'),
      node('topic', 'urbanmove-reservas-events'),
      node('topic', 'urbanmove-viajes-events'),
    ];
    expect(pairs(assignDomains(nodes, noTags))).toEqual([
      ['reservations-events-dlq', 'reservations', 'name'],
      ['reservations-events-consumer', 'reservations', 'name'],
      ['disponibilidad-reservas-dlq', 'disponibilidad', 'name'],
      ['disponibilidad-reservas-queue', 'disponibilidad', 'name'],
      ['disponibilidad-viajes-queue', 'disponibilidad', 'name'],
      ['inventario-adquisiciones-queue', 'inventario', 'name'],
      ['prueba-viajes-queue', 'prueba', 'name'],
      ['reservations-events', 'reservations', 'name'],
      ['urbanmove-reservas-events', 'urbanmove', 'name'],
      ['urbanmove-viajes-events', 'urbanmove', 'name'],
    ]);
  });

  it('en la arquitectura de ejemplo salta el prefijo demo aunque el bus default no lo lleve', () => {
    const nodes = [
      node('topic', 'demo-orders'),
      node('queue', 'demo-orders-queue'),
      node('queue', 'demo-orders-dlq'),
      node('lambda', 'demo-process-order'),
      node('bucket', 'demo-receipts'),
      node('eventbus', 'default'),
    ];
    expect(pairs(assignDomains(nodes, noTags))).toEqual([
      ['demo-orders', 'orders', 'name'],
      ['demo-orders-queue', 'orders', 'name'],
      ['demo-orders-dlq', 'orders', 'name'],
      ['demo-process-order', 'process', 'name'],
      ['demo-receipts', 'receipts', 'name'],
      ['default', 'default', 'name'],
    ]);
  });

  it('con prefijo común lo salta y agrupa por la palabra siguiente', () => {
    const nodes = [
      node('topic', 'demo-orders'),
      node('queue', 'demo-orders-queue'),
      node('bucket', 'demo-receipts'),
    ];
    expect(pairs(assignDomains(nodes, noTags))).toEqual([
      ['demo-orders', 'orders', 'name'],
      ['demo-orders-queue', 'orders', 'name'],
      ['demo-receipts', 'receipts', 'name'],
    ]);
  });

  it('una etiqueta gana al nombre y marca groupSource tag', () => {
    const tagged = node('queue', 'pagos-cola');
    const other = node('queue', 'envios-cola');
    const out = assignDomains([tagged, other], new Map([[tagged.id, { domain: ' facturacion ' }]]));
    expect(pairs(out)).toEqual([
      ['pagos-cola', 'facturacion', 'tag'],
      ['envios-cola', 'envios', 'name'],
    ]);
  });

  it('no toca un nodo que ya trae group, ni aunque tenga etiqueta', () => {
    const fixed = node('queue', 'pagos-cola', { group: 'escenario' });
    const out = assignDomains(
      [fixed, node('queue', 'envios-cola')],
      new Map([[fixed.id, { domain: 'otro' }]]),
    );
    expect(out[0]).toEqual(fixed);
    expect(out[0]?.groupSource).toBeUndefined();
  });

  it('los nodos app y other no reciben dominio por nombre ni cuentan para el prefijo común', () => {
    const nodes = [
      node('queue', 'demo-orders'),
      node('queue', 'demo-receipts'),
      node('app', 'host.docker.internal:8081'),
      node('other', 'x'),
    ];
    const out = assignDomains(nodes, noTags);
    // Si contaran, el prefijo común no sería demo y el dominio sería «demo».
    expect(pairs(out)).toEqual([
      ['demo-orders', 'orders', 'name'],
      ['demo-receipts', 'receipts', 'name'],
      ['host.docker.internal:8081', undefined, undefined],
      ['x', undefined, undefined],
    ]);
  });

  it('un nodo app o other con etiqueta sí recibe su dominio', () => {
    const app = node('app', 'avisos');
    const out = assignDomains([app], new Map([[app.id, { 'pulse:domain': 'notificaciones' }]]));
    expect(pairs(out)).toEqual([['avisos', 'notificaciones', 'tag']]);
  });

  it('no modifica los nodos de entrada y mantiene el orden', () => {
    const a = node('queue', 'a-uno');
    const b = node('queue', 'b-dos');
    const out = assignDomains([a, b], noTags);
    expect(a.group).toBeUndefined();
    expect(out.map((n) => n.id)).toEqual([a.id, b.id]);
  });

  it('con una lista vacía devuelve una lista vacía', () => {
    expect(assignDomains([], noTags)).toEqual([]);
  });
});

describe('dominio por el tema del flujo', () => {
  const noTags = new Map<string, Tags>();
  const queue = (label: string) => node('queue', label);
  const topic = (label: string) => node('topic', label);
  const link = (a: GraphNode, b: GraphNode) => ({
    id: `${a.id}>${b.id}`,
    source: a.id,
    target: b.id,
    origin: 'discovered' as const,
  });
  const groups = (out: readonly GraphNode[]) => out.map((n) => [n.group, n.groupSource]);

  it('un tópico y sus colas toman la palabra que comparten, no la primera', () => {
    const t = topic('urbanmove-viajes-events');
    const q = queue('disponibilidad-viajes-queue');
    const dlq = queue('disponibilidad-viajes-dlq');
    const p = queue('prueba-viajes-queue');
    const out = assignDomains([t, q, dlq, p], noTags, [link(t, q), link(q, dlq), link(t, p)]);
    expect(groups(out)).toEqual(Array(4).fill(['viajes', 'flow']));
  });

  it('en un empate gana la palabra que va antes', () => {
    const a = queue('expiracion-reservas-schedule');
    const b = queue('expiracion-reservas-handler');
    const out = assignDomains([a, b, queue('pagos-cola')], noTags, [link(a, b)]);
    expect(out[0]?.group).toBe('expiracion');
  });

  it('sin una palabra en más de la mitad, cada uno va por su nombre', () => {
    const bus = topic('central');
    const a = queue('pagos-cola');
    const b = queue('envios-cola');
    const out = assignDomains([bus, a, b], noTags, [link(bus, a), link(bus, b)]);
    expect(groups(out)).toEqual([
      ['central', 'name'],
      ['pagos', 'name'],
      ['envios', 'name'],
    ]);
  });

  it('las palabras genéricas no son un tema y la etiqueta sigue mandando', () => {
    const t = topic('pagos-events');
    const q = queue('envios-events');
    expect(originThemes([t, q], [link(t, q)], undefined).size).toBe(0);
    const out = assignDomains([t, queue('cobros-pagos')], new Map([[t.id, { domain: 'caja' }]]), [
      link(t, queue('cobros-pagos')),
    ]);
    expect(groups(out)).toEqual([
      ['caja', 'tag'],
      ['pagos', 'flow'],
    ]);
  });
});

describe('dominio por el tema de cada origen, con la arquitectura real de UrbanMove', () => {
  // Los 27 recursos y 23 conexiones que descubre Pulse en el LocalStack de UrbanMove. La Lambda
  // `ingesta-analitica` consume de tres temas y une los flujos: el tema no puede salir del grupo
  // conectado entero, sino de cada origen.
  const kinds: Record<string, GraphNode['kind']> = {
    'reservations-events': 'topic',
    'urbanmove-reservas-events': 'topic',
    'urbanmove-viajes-events': 'topic',
    'urbanmove-adquisiciones-events': 'topic',
    'expiracion-reservas#schedule': 'schedule',
    'expiracion-reservas': 'lambda',
    'ingesta-analitica': 'lambda',
    'urbanmove-datalake': 'bucket',
  };
  const labels = [
    'reservations-events',
    'urbanmove-reservas-events',
    'urbanmove-viajes-events',
    'urbanmove-adquisiciones-events',
    'reservations-events-dlq',
    'reservations-events-consumer',
    'prueba-viajes-queue',
    'inventario-adquisiciones-dlq',
    'inventario-adquisiciones-queue',
    'reservas-viajes-dlq',
    'reservas-viajes-queue',
    'disponibilidad-viajes-dlq',
    'disponibilidad-reservas-dlq',
    'disponibilidad-adquisiciones-dlq',
    'disponibilidad-adquisiciones-queue',
    'disponibilidad-reservas-queue',
    'disponibilidad-viajes-queue',
    'ingesta-viajes-dlq',
    'ingesta-adquisiciones-dlq',
    'ingesta-reservas-dlq',
    'ingesta-viajes-queue',
    'ingesta-reservas-queue',
    'ingesta-adquisiciones-queue',
    'expiracion-reservas',
    'ingesta-analitica',
    'urbanmove-datalake',
    'expiracion-reservas#schedule',
  ];
  // La programación y la Lambda se llaman igual: el id las distingue, la etiqueta no.
  const nodes: GraphNode[] = labels.map((key) => ({
    id: key,
    kind: kinds[key] ?? 'queue',
    label: key.replace('#schedule', ''),
  }));
  const edges = [
    ['reservations-events', 'reservations-events-consumer'],
    ['urbanmove-reservas-events', 'disponibilidad-reservas-queue'],
    ['urbanmove-viajes-events', 'disponibilidad-viajes-queue'],
    ['urbanmove-adquisiciones-events', 'disponibilidad-adquisiciones-queue'],
    ['urbanmove-viajes-events', 'prueba-viajes-queue'],
    ['urbanmove-adquisiciones-events', 'inventario-adquisiciones-queue'],
    ['urbanmove-viajes-events', 'reservas-viajes-queue'],
    ['urbanmove-viajes-events', 'ingesta-viajes-queue'],
    ['urbanmove-reservas-events', 'ingesta-reservas-queue'],
    ['urbanmove-adquisiciones-events', 'ingesta-adquisiciones-queue'],
    ['reservations-events-consumer', 'reservations-events-dlq'],
    ['inventario-adquisiciones-queue', 'inventario-adquisiciones-dlq'],
    ['reservas-viajes-queue', 'reservas-viajes-dlq'],
    ['disponibilidad-adquisiciones-queue', 'disponibilidad-adquisiciones-dlq'],
    ['disponibilidad-reservas-queue', 'disponibilidad-reservas-dlq'],
    ['disponibilidad-viajes-queue', 'disponibilidad-viajes-dlq'],
    ['ingesta-viajes-queue', 'ingesta-viajes-dlq'],
    ['ingesta-reservas-queue', 'ingesta-reservas-dlq'],
    ['ingesta-adquisiciones-queue', 'ingesta-adquisiciones-dlq'],
    ['ingesta-viajes-queue', 'ingesta-analitica'],
    ['ingesta-adquisiciones-queue', 'ingesta-analitica'],
    ['ingesta-reservas-queue', 'ingesta-analitica'],
    ['expiracion-reservas#schedule', 'expiracion-reservas'],
  ].map(([source, target]) => ({
    id: `${source}>${target}`,
    source: source!,
    target: target!,
    origin: 'discovered' as const,
  }));

  const byGroup = (out: readonly GraphNode[]) => {
    const groups: Record<string, string[]> = {};
    for (const n of out) (groups[`${n.group} (${n.groupSource})`] ??= []).push(n.id);
    for (const list of Object.values(groups)) list.sort();
    return groups;
  };

  it('agrupa por tema: viajes, reservas, adquisiciones y reservations', () => {
    expect(byGroup(assignDomains(nodes, new Map(), edges))).toEqual({
      'viajes (flow)': [
        'disponibilidad-viajes-dlq',
        'disponibilidad-viajes-queue',
        'ingesta-viajes-dlq',
        'ingesta-viajes-queue',
        'prueba-viajes-queue',
        'reservas-viajes-dlq',
        'reservas-viajes-queue',
        'urbanmove-viajes-events',
      ],
      'reservas (flow)': [
        'disponibilidad-reservas-dlq',
        'disponibilidad-reservas-queue',
        'expiracion-reservas',
        'expiracion-reservas#schedule',
        'ingesta-reservas-dlq',
        'ingesta-reservas-queue',
        'urbanmove-reservas-events',
      ],
      'adquisiciones (flow)': [
        'disponibilidad-adquisiciones-dlq',
        'disponibilidad-adquisiciones-queue',
        'ingesta-adquisiciones-dlq',
        'ingesta-adquisiciones-queue',
        'inventario-adquisiciones-dlq',
        'inventario-adquisiciones-queue',
        'urbanmove-adquisiciones-events',
      ],
      'reservations (flow)': [
        'reservations-events',
        'reservations-events-consumer',
        'reservations-events-dlq',
      ],
      // Recibe de los tres temas: no es de ninguno, va por su nombre.
      'ingesta (name)': ['ingesta-analitica'],
      // `urbanmove` empieza el nombre de varios orígenes con temas distintos: es el proyecto.
      'datalake (name)': ['urbanmove-datalake'],
    });
  });

  it('una cola va con el tema de su tópico aunque su nombre empiece por otro', () => {
    const out = assignDomains(nodes, new Map(), edges);
    expect(out.find((n) => n.id === 'reservas-viajes-queue')?.group).toBe('viajes');
  });

  it('la etiqueta de un recurso sigue mandando sobre el tema', () => {
    const tags = new Map<string, Tags>([['reservations-events', { domain: 'reservas' }]]);
    const out = assignDomains(nodes, tags, edges);
    expect(out.find((n) => n.id === 'reservations-events')).toMatchObject({
      group: 'reservas',
      groupSource: 'tag',
    });
    // Sus colas no llevan etiqueta: siguen con el tema deducido.
    expect(out.find((n) => n.id === 'reservations-events-dlq')?.group).toBe('reservations');
  });
});

describe('originThemes', () => {
  const queue = (label: string) => node('queue', label);
  const topic = (label: string) => node('topic', label);
  const link = (a: GraphNode, b: GraphNode) => ({
    id: `${a.id}>${b.id}`,
    source: a.id,
    target: b.id,
    origin: 'discovered' as const,
  });

  it('el tema de un origen es la palabra de su nombre que más se repite detrás de él', () => {
    const t = topic('tienda-pedidos-events');
    const a = queue('envios-pedidos-queue');
    const b = queue('facturas-pedidos-queue');
    expect(originThemes([t, a, b], [link(t, a), link(t, b)], undefined)).toEqual(
      new Map([[t.id, 'pedidos']]),
    );
  });

  it('un origen sin nada detrás no tiene tema', () => {
    expect(originThemes([topic('pedidos-events')], [], undefined).size).toBe(0);
  });

  it('sin una palabra en más de la mitad no hay tema', () => {
    const t = topic('central-bus');
    const a = queue('pagos-cola');
    const b = queue('envios-cola');
    const c = queue('central-cola');
    expect(originThemes([t, a, b, c], [link(t, a), link(t, b), link(t, c)], undefined).size).toBe(
      0,
    );
  });

  it('en un empate prefiere el tema de otro origen', () => {
    const s = topic('expiracion-reservas');
    const l = queue('expiracion-reservas-handler');
    const t = topic('tienda-reservas-events');
    const q = queue('avisos-reservas-queue');
    const themes = originThemes([s, l, t, q], [link(s, l), link(t, q)], undefined);
    expect(themes.get(s.id)).toBe('reservas');
  });

  it('no cuenta el prefijo del proyecto', () => {
    const t = topic('demo-orders');
    const q = queue('demo-orders-queue');
    expect(originThemes([t, q], [link(t, q)], 'demo').get(t.id)).toBe('orders');
  });
});

describe('orígenes sin tema y ciclos', () => {
  const queue = (label: string) => node('queue', label);
  const topic = (label: string) => node('topic', label);
  const link = (a: GraphNode, b: GraphNode) => ({
    id: `${a.id}>${b.id}`,
    source: a.id,
    target: b.id,
    origin: 'discovered' as const,
  });
  const groups = (out: readonly GraphNode[]) => out.map((n) => [n.label, n.group, n.groupSource]);

  it('si un origen no tiene tema, el tema sale de lo que hay debajo (bus default → tópico)', () => {
    const bus = node('eventbus', 'default');
    const t = topic('tienda-pedidos-events');
    const a = queue('envios-pedidos-queue');
    const b = queue('facturas-pedidos-queue');
    const out = assignDomains([bus, t, a, b], new Map(), [link(bus, t), link(t, a), link(t, b)]);
    expect(groups(out)).toEqual([
      ['default', 'default', 'name'],
      ['tienda-pedidos-events', 'pedidos', 'flow'],
      ['envios-pedidos-queue', 'pedidos', 'flow'],
      ['facturas-pedidos-queue', 'pedidos', 'flow'],
    ]);
  });

  it('un origen sin tema no impide que dos tópicos de debajo tengan el suyo', () => {
    const bus = node('eventbus', 'default');
    const p = topic('tienda-pedidos-events');
    const pq = queue('envios-pedidos-queue');
    const u = topic('tienda-usuarios-events');
    const uq = queue('avisos-usuarios-queue');
    const out = assignDomains([bus, p, pq, u, uq], new Map(), [
      link(bus, p),
      link(bus, u),
      link(p, pq),
      link(u, uq),
    ]);
    expect(out.map((n) => n.group)).toEqual([
      'default',
      'pedidos',
      'pedidos',
      'usuarios',
      'usuarios',
    ]);
  });

  it('un ciclo sin nada que entre desde fuera también tiene tema', () => {
    const q = queue('cobros-pagos-queue');
    const fn = node('lambda', 'pagos-worker');
    const t = topic('reintentos-pagos-topic');
    const out = assignDomains([q, fn, t], new Map(), [link(q, fn), link(fn, t), link(t, q)]);
    expect(groups(out)).toEqual([
      ['cobros-pagos-queue', 'pagos', 'flow'],
      ['pagos-worker', 'pagos', 'flow'],
      ['reintentos-pagos-topic', 'pagos', 'flow'],
    ]);
  });

  it('un ciclo sin ningún tema termina y cada recurso va por su nombre', () => {
    const a = queue('cobros-cola');
    const b = topic('avisos-topic');
    const c = queue('envios-cola');
    const out = assignDomains([a, b, c], new Map(), [link(a, b), link(b, c), link(c, a)]);
    expect(out.map((n) => [n.group, n.groupSource])).toEqual([
      ['cobros', 'name'],
      ['avisos', 'name'],
      ['envios', 'name'],
    ]);
  });
});
