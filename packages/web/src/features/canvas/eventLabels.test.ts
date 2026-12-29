import type { Graph, GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import type { Route } from './edgePath.js';
import {
  eventLabels,
  eventNames,
  LABEL_HEIGHT,
  labelText,
  type LabelledEdge,
} from './eventLabels.js';
import { BUS_ID } from './eventMap.js';

const node = (id: string, kind: GraphNode['kind']): GraphNode => ({ id, kind, label: id });
const graphOf = (nodes: GraphNode[], edges: string[]): Graph => ({
  nodes,
  edges: edges.map((e) => {
    const [source, target] = e.split('>') as [string, string];
    return { id: e, source, target, origin: 'discovered' };
  }),
});

describe('eventNames', () => {
  const nodes = [
    node('a', 'container'),
    node('b', 'container'),
    node('lector', 'container'),
    node('t', 'topic'),
    node('q', 'queue'),
  ];

  it('en vivo completa quién publica, si solo puede ser uno, y quién lee', () => {
    const names = eventNames(graphOf(nodes, ['a>t', 't>q', 'q>lector']), { 't>q': ['Pagado'] });
    expect(Object.fromEntries(names)).toEqual({
      'a>t': ['Pagado'],
      't>q': ['Pagado'],
      'q>lector': ['Pagado'],
    });
  });

  it('con dos publicadores no se inventa cuál ha sido', () => {
    const names = eventNames(graphOf(nodes, ['a>t', 'b>t', 't>q']), { 't>q': ['Pagado'] });
    expect([...names.keys()]).toEqual(['t>q']);
  });

  it('ver un evento en una conexión no borra los que ya se le conocían', () => {
    const names = eventNames(graphOf(nodes, ['a>t', 't>q', 'q>lector']), {
      't>q': ['Creado', 'Pagado'],
      'q>lector': ['Pagado', 'Reintento'],
    });
    expect(names.get('a>t')).toEqual(['Creado', 'Pagado']);
    expect(names.get('q>lector')).toEqual(['Creado', 'Pagado', 'Reintento']);
  });

  it('con varios publicadores, cada uno solo tiene lo que se le ha visto', () => {
    const names = eventNames(graphOf(nodes, ['a>t', 'b>t', 't>q']), {
      'a>t': ['Creado'],
      't>q': ['Creado', 'Pagado'],
    });
    expect(names.get('a>t')).toEqual(['Creado']);
    expect(names.has('b>t')).toBe(false);
  });
});

describe('labelText', () => {
  it('enseña el primero y cuenta los demás; un nombre larguísimo se corta', () => {
    expect(labelText(['VehicleReserved'])).toBe('VehicleReserved');
    expect(labelText(['VehicleReserved', 'ReservationExpired', 'X'])).toBe('VehicleReserved +2');
    expect(labelText(['x'.repeat(80)])).toHaveLength(30);
  });
});

describe('eventLabels', () => {
  const BUS = { y: 0, height: 80 };
  const GAP = 104;
  /** Una flecha vertical entre una zona de encima y el bus, en `x`. */
  const above = (x: number): Route => [
    { x, y: -120 },
    { x, y: 0 },
  ];
  const publish = (id: string, target = BUS_ID): LabelledEdge => ({
    id,
    source: id,
    target,
    keys: [id],
  });
  const place = (
    edges: LabelledEdge[],
    routes: Record<string, Route>,
    names: Record<string, string[]>,
    inside: string[] = [],
  ) => eventLabels(edges, routes, new Map(Object.entries(names)), BUS, GAP, new Set(inside));

  it('va centrada en su flecha, en el hueco entre la zona y el bus', () => {
    const { a } = place([publish('a')], { a: above(100) }, { a: ['Creado'] });
    expect(a).toMatchObject({ text: 'Creado', x: 100, y: -52 });
  });

  it('sin nombre, sin ruta o sin tramo vertical en el hueco no hay etiqueta', () => {
    const flat: Route = [
      { x: 0, y: -50 },
      { x: 90, y: -50 },
    ];
    const edges = [publish('a'), publish('b'), publish('c')];
    expect(place(edges, { a: above(0), c: flat }, { b: ['B'], c: ['C'] })).toEqual({});
  });

  it('junto a otra flecha se aparta sin soltar la suya', () => {
    const { a } = place(
      [publish('a'), publish('b')],
      { a: above(100), b: above(144) },
      { a: ['VehicleWithdrawnForMaintenance'] },
    );
    expect(a!.x + a!.width / 2).toBeLessThan(144);
    expect(a!.x + a!.width / 2).toBeGreaterThan(100);
  });

  it('con muchas flechas juntas ninguna se monta en otra', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `e${i}`);
    const labels = Object.values(
      place(
        ids.map((id) => publish(id)),
        Object.fromEntries(ids.map((id, i) => [id, above(i * 30)])),
        Object.fromEntries(ids.map((id) => [id, ['VehicleReserved', id]])),
      ),
    );
    expect(labels.length).toBeGreaterThan(3);
    labels.forEach((a, i) => {
      for (const b of labels.slice(i + 1)) {
        const apart =
          Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= LABEL_HEIGHT;
        expect(apart).toBe(true);
      }
    });
  });

  it('desplegado, también en lo que sale de una cola hacia quien la lee, y no en lo de dentro', () => {
    const edges = [
      publish('a', 't'),
      { id: 'lee', source: 'q', target: 's', keys: ['lee'] },
      { id: 'dentro', source: 't', target: 'q', keys: ['dentro'] },
      publish('directa', 's'),
    ];
    const routes = Object.fromEntries(edges.map((e, i) => [e.id, above(i * 300)]));
    const names = Object.fromEntries(edges.map((e) => [e.id, ['X']]));
    expect(Object.keys(place(edges, routes, names, ['t', 'q'])).sort()).toEqual(['a', 'lee']);
    // Plegado, igual.
    const listen = { id: 'lee', source: BUS_ID, target: 's', keys: ['lee'] };
    expect(Object.keys(place([listen], { lee: above(0) }, names))).toEqual(['lee']);
  });
});
