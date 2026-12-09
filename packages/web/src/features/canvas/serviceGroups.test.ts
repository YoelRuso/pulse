import type { Graph, GraphEdge, GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { boxMembers, sectionOf, serviceGroups } from './serviceGroups.js';

const node = (id: string, kind: GraphNode['kind'], extra: Partial<GraphNode> = {}): GraphNode => ({
  id,
  kind,
  label: id,
  ...extra,
});
const edge = (source: string, target: string): GraphEdge => ({
  id: `${source}->${target}`,
  source,
  target,
  origin: 'discovered',
});

/** Como UrbanMove en vivo con la configuración del asistente. */
const graph: Graph = {
  nodes: [
    node('reservas', 'container', { label: 'Reservas' }),
    node('disponibilidad', 'container', { label: 'Disponibilidad' }),
    node('inventario', 'container', { label: 'Inventario' }),
    node('urbanmove-reservas-events', 'topic', { group: 'Reservas' }),
    node('urbanmove-adquisiciones-events', 'topic', { group: 'Adquisiciones' }),
    node('disponibilidad-reservas-queue', 'queue', { group: 'Reservas' }),
    node('disponibilidad-reservas-dlq', 'queue', { dlq: true, group: 'Reservas' }),
    node('ingesta-reservas-queue', 'queue', { group: 'Reservas' }),
    node('inventario-adquisiciones-queue', 'queue', { group: 'Adquisiciones' }),
    node('inventario-adquisiciones-dlq', 'queue', { dlq: true, group: 'Adquisiciones' }),
    node('prueba-viajes-queue', 'queue', { group: 'Viajes' }),
    node('ingesta-analitica', 'lambda'),
    node('expiracion-reservas', 'lambda'),
    node('expiracion-reservas-schedule', 'schedule'),
    node('urbanmove-datalake', 'bucket', { group: 'Datalake' }),
  ],
  edges: [
    edge('reservas', 'urbanmove-reservas-events'),
    edge('urbanmove-reservas-events', 'disponibilidad-reservas-queue'),
    edge('urbanmove-reservas-events', 'ingesta-reservas-queue'),
    edge('disponibilidad-reservas-queue', 'disponibilidad'),
    edge('disponibilidad-reservas-queue', 'disponibilidad-reservas-dlq'),
    edge('ingesta-reservas-queue', 'ingesta-analitica'),
    edge('urbanmove-adquisiciones-events', 'inventario-adquisiciones-queue'),
    edge('inventario-adquisiciones-queue', 'inventario-adquisiciones-dlq'),
    edge('expiracion-reservas-schedule', 'expiracion-reservas'),
  ],
};

describe('serviceGroups', () => {
  const layout = serviceGroups(graph);
  const at = (id: string) => layout.placement.get(id);

  it('cada servicio propio es una caja', () => {
    expect(at('reservas')).toEqual({ box: 'svc:reservas', section: 'service', reason: 'owner' });
    expect(layout.boxes.find((b) => b.id === 'svc:disponibilidad')).toEqual({
      id: 'svc:disponibilidad',
      label: 'Disponibilidad',
      ownerId: 'disponibilidad',
      inferred: false,
    });
  });

  it('una cola es de quien la lee, y su DLQ va con ella', () => {
    expect(at('disponibilidad-reservas-queue')).toMatchObject({
      box: 'svc:disponibilidad',
      section: 'queues',
      reason: 'reads',
    });
    expect(at('disponibilidad-reservas-dlq')).toMatchObject({
      box: 'svc:disponibilidad',
      section: 'dlq',
      reason: 'dlq',
    });
  });

  it('una cola que nadie lee va con el servicio que la nombra', () => {
    // Inventario no aparece como lector, pero la cola empieza por su nombre.
    expect(at('inventario-adquisiciones-queue')).toMatchObject({
      box: 'svc:inventario',
      reason: 'name',
    });
    expect(at('inventario-adquisiciones-dlq')).toMatchObject({ box: 'svc:inventario' });
  });

  it('un tópico es de quien publica en él', () => {
    expect(at('urbanmove-reservas-events')).toMatchObject({
      box: 'svc:reservas',
      section: 'publishes',
      reason: 'publishes',
    });
  });

  it('una Lambda que nombra a un servicio es suya; si no, tiene su propia caja', () => {
    expect(at('expiracion-reservas')).toMatchObject({ box: 'svc:reservas', reason: 'name' });
    expect(at('ingesta-analitica')).toEqual({
      box: 'svc:ingesta-analitica',
      section: 'service',
      reason: 'owner',
    });
    expect(at('ingesta-reservas-queue')).toMatchObject({ box: 'svc:ingesta-analitica' });
  });

  it('una programación va con el dueño al que llama', () => {
    expect(at('expiracion-reservas-schedule')).toMatchObject({
      box: 'svc:reservas',
      section: 'triggers',
      reason: 'calls',
    });
  });

  it('lo que no es de nadie va a una caja por su dominio', () => {
    expect(at('urbanmove-adquisiciones-events')).toMatchObject({
      box: 'grp:Adquisiciones',
      reason: 'domain',
    });
    expect(layout.boxes.find((b) => b.id === 'grp:Adquisiciones')?.inferred).toBe(false);
    expect(layout.boxes.find((b) => b.id === 'grp:Datalake')?.ownerId).toBeNull();
  });

  it('todo nodo tiene sitio, y cada caja tiene al menos uno', () => {
    expect(layout.placement.size).toBe(graph.nodes.length);
    for (const box of layout.boxes) expect(boxMembers(layout, box.id).length).toBeGreaterThan(0);
  });

  it('con dos servicios igual de parecidos no elige: la Lambda tiene su caja', () => {
    const tie = serviceGroups({
      nodes: [
        node('app-mant', 'app', { label: 'App mantenimiento' }),
        node('ordenes', 'container', { label: 'Órdenes de mantenimiento' }),
        node('deteccion', 'lambda', { label: 'Detección de mantenimiento' }),
      ],
      edges: [],
    });
    expect(tie.placement.get('deteccion')).toMatchObject({ box: 'svc:deteccion', reason: 'owner' });
  });

  it('las palabras genéricas no emparejan', () => {
    const generic = serviceGroups({
      nodes: [
        node('orders', 'container', { label: 'order-service' }),
        node('payments', 'lambda', { label: 'payment-service-handler' }),
        node('x', 'topic', { label: 'sin-grupo' }),
      ],
      edges: [],
    });
    expect(generic.placement.get('payments')?.box).toBe('svc:payments');
    expect(generic.placement.get('x')?.box).toBe('grp:Sin dominio');
  });
});

it('sectionOf por tipo', () => {
  expect(sectionOf(node('a', 'eventbus'))).toBe('publishes');
  expect(sectionOf(node('a', 'queue', { dlq: true }))).toBe('dlq');
  expect(sectionOf(node('a', 'bucket'))).toBe('other');
});

describe('servicios deducidos del nombre de sus colas', () => {
  const layout = serviceGroups({
    nodes: [
      node('urbanmove-reservas-events', 'topic', { group: 'reservas' }),
      node('urbanmove-viajes-events', 'topic', { group: 'viajes' }),
      node('disponibilidad-reservas-queue', 'queue'),
      node('disponibilidad-viajes-queue', 'queue'),
      node('disponibilidad-viajes-dlq', 'queue', { dlq: true }),
      node('reservas-viajes-queue', 'queue'),
      node('urbanmove-viajes-consumer', 'queue', { group: 'viajes' }),
    ],
    edges: [
      edge('urbanmove-reservas-events', 'disponibilidad-reservas-queue'),
      edge('urbanmove-viajes-events', 'disponibilidad-viajes-queue'),
      edge('urbanmove-viajes-events', 'reservas-viajes-queue'),
      edge('urbanmove-viajes-events', 'urbanmove-viajes-consumer'),
      edge('disponibilidad-viajes-queue', 'disponibilidad-viajes-dlq'),
    ],
  });
  const at = (id: string) => layout.placement.get(id)?.box;

  it('las colas que nadie conocido lee van con el servicio de su primera palabra', () => {
    expect(at('disponibilidad-reservas-queue')).toBe('svc:~disponibilidad');
    expect(at('disponibilidad-viajes-queue')).toBe('svc:~disponibilidad');
    expect(at('disponibilidad-viajes-dlq')).toBe('svc:~disponibilidad');
    expect(layout.boxes.find((b) => b.id === 'svc:~disponibilidad')).toEqual({
      id: 'svc:~disponibilidad',
      label: 'Disponibilidad',
      ownerId: null,
      inferred: true,
    });
  });

  it('la primera palabra no vale si es la del tópico que la alimenta (proyecto o tema)', () => {
    expect(at('urbanmove-viajes-consumer')).toBe('grp:viajes');
  });

  it('el dominio que se llama como un servicio deducido va con él', () => {
    expect(at('reservas-viajes-queue')).toBe('svc:~reserva');
    expect(at('urbanmove-reservas-events')).toBe('svc:~reserva');
    expect(layout.placement.get('urbanmove-reservas-events')?.section).toBe('publishes');
  });
});
