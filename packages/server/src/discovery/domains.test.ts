// Dominio de cada recurso (ADR 0011): etiquetas, palabras del nombre y prefijo común.
import type { GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import {
  assignDomains,
  commonPrefix,
  domainFromName,
  domainFromTags,
  flowTheme,
  nameWords,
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
    expect(flowTheme([t.label, q.label], undefined)).toBeUndefined();
    const out = assignDomains([t, queue('cobros-pagos')], new Map([[t.id, { domain: 'caja' }]]), [
      link(t, queue('cobros-pagos')),
    ]);
    expect(groups(out)).toEqual([
      ['caja', 'tag'],
      ['pagos', 'flow'],
    ]);
  });
});
