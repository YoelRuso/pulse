import type { Graph, GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import urbanmove from '../simulation/fixtures/urbanmove.json' with { type: 'json' };
import {
  BUS_ID,
  eventMap,
  eventMembership,
  MAX_ROWS,
  orderByLinks,
  splitSides,
  zoneGrid,
} from './eventMap.js';

const node = (id: string, kind: GraphNode['kind'], group?: string): GraphNode => ({
  id,
  kind,
  label: id,
  ...(group ? { group } : {}),
});
const graph = (nodes: GraphNode[], edges: [string, string][]): Graph => ({
  nodes,
  edges: edges.map(([source, target]) => ({
    id: `${source}>${target}`,
    source,
    target,
    origin: 'discovered',
  })),
});
const link = (source: string, target: string) => ({ source, target });

describe('eventMap', () => {
  it('mensajería al bus y lo demás a la zona de su dominio', () => {
    const map = eventMap(
      graph(
        [
          node('pedidos', 'container', 'Pedidos'),
          node('topic', 'topic', 'Pedidos'),
          node('cola', 'queue', 'Envíos'),
          node('envios', 'lambda', 'Envíos'),
          node('fotos', 'bucket'),
        ],
        [
          ['pedidos', 'topic'],
          ['topic', 'cola'],
          ['cola', 'envios'],
          ['envios', 'fotos'],
        ],
      ),
    );
    expect(map.bus).toEqual(['topic', 'cola']);
    expect(map.zones.map((z) => [z.label, z.members])).toEqual([
      ['Pedidos', ['pedidos']],
      ['Envíos', ['envios']],
      ['Sin dominio', ['fotos']],
    ]);
    expect(map.touches.get('pedidos')).toEqual({ publishes: true, listens: false });
    expect(map.touches.get('envios')).toEqual({ publishes: false, listens: true });
    expect(map.direct).toEqual([link('envios', 'fotos')]);
  });

  it('quien publica y escucha hace las dos cosas', () => {
    const map = eventMap(
      graph(
        [node('s', 'container'), node('t', 'topic'), node('q', 'queue')],
        [
          ['s', 't'],
          ['q', 's'],
        ],
      ),
    );
    expect(map.touches.get('s')).toEqual({ publishes: true, listens: true });
  });

  it('una aplicación sin dominio va suelta solo si llama a algo que tiene zona', () => {
    const { loose, zones } = eventMap(
      graph(
        [
          node('web', 'app'),
          node('sola', 'app'),
          node('a', 'app'),
          node('b', 'app'),
          node('api', 'container', 'Pedidos'),
        ],
        [
          ['web', 'api'],
          ['a', 'b'],
        ],
      ),
    );
    expect(loose).toEqual(['web']);
    expect(zones.find((z) => z.label === 'Sin dominio')?.members).toEqual(['sola', 'a', 'b']);
  });

  it('una conexión a un recurso desconocido no cuenta', () => {
    const map = eventMap(graph([node('s', 'container')], [['s', 'nada']]));
    expect(map.touches.size).toBe(0);
    expect(map.direct).toEqual([]);
  });

  it('cada recurso de UrbanMove está en un solo sitio', () => {
    const g = urbanmove.graph as Graph;
    const map = eventMap(g);
    const all = [...map.bus, ...map.loose, ...map.zones.flatMap((z) => z.members)];
    expect([...all].sort()).toEqual(g.nodes.map((n) => n.id).sort());
    expect(map.loose).toEqual(['app-usr']);
    expect(eventMembership(g).get('q-dlq')).toEqual([BUS_ID]);
    expect(eventMembership(g).has('app-usr')).toBe(false);
  });
});

describe('orderByLinks', () => {
  it('deja seguidos a los que se llaman, quien llama primero', () => {
    expect(orderByLinks(['a', 'destino', 'b', 'origen'], [link('origen', 'destino')])).toEqual([
      'a',
      'b',
      'origen',
      'destino',
    ]);
  });

  it('termina aunque se llamen en círculo', () => {
    expect(orderByLinks(['a', 'b'], [link('a', 'b'), link('b', 'a')])).toEqual(['a', 'b']);
  });
});

describe('zoneGrid', () => {
  it('quien toca el bus tiene su columna en la primera fila, y los demás van detrás', () => {
    const { cells, columns, rows } = zoneGrid(
      ['api', 'lambda', 'panel'],
      new Map([
        ['api', true],
        ['lambda', true],
      ]),
      [link('lambda', 'panel')],
    );
    expect(cells.get('api')).toEqual({ column: 0, row: 0 });
    expect(cells.get('lambda')).toEqual({ column: 1, row: 0 });
    expect(cells.get('panel')).toEqual({ column: 1, row: 1 });
    expect([columns, rows]).toEqual([2, 2]);
  });

  it('una cadena larga va y vuelve sin pasar de las filas que hay', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const links = ids.slice(1).map((id, i) => link(ids[i]!, id));
    const { cells, columns, rows } = zoneGrid(ids, new Map([['a', true]]), links);
    expect([columns, rows]).toEqual([3, MAX_ROWS]);
    // Cada uno queda pegado al anterior.
    for (const { source, target } of links) {
      const s = cells.get(source)!;
      const t = cells.get(target)!;
      expect(Math.abs(s.column - t.column) + Math.abs(s.row - t.row)).toBe(1);
    }
  });

  it('no pone nada detrás de quien recibe llamadas de fuera', () => {
    const { cells } = zoneGrid(
      ['api', 'otra', 'cron'],
      new Map([
        ['api', true],
        ['otra', true],
      ]),
      [link('cron', 'api')],
      new Set(['api']),
    );
    expect(cells.get('cron')).toEqual({ column: 1, row: 1 });
  });

  it('muchos recursos sin conexiones: cada uno en su hueco', () => {
    const ids = Array.from({ length: 20 }, (_, i) => `n${i}`);
    const { cells, columns, rows } = zoneGrid(ids, new Map(), []);
    expect(new Set([...cells.values()].map((c) => `${c.column},${c.row}`)).size).toBe(20);
    expect(rows).toBe(MAX_ROWS);
    expect(columns).toBe(7);
  });

  it('con cientos de recursos sigue siendo inmediato', () => {
    const ids = Array.from({ length: 600 }, (_, i) => `n${i}`);
    const start = performance.now();
    const { cells } = zoneGrid(ids, new Map(), []);
    expect(cells.size).toBe(600);
    // Antes tardaba minutos: con este margen no depende de lo cargado que esté el equipo.
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('una zona vacía no mide nada', () => {
    expect(zoneGrid([], new Map(), [])).toMatchObject({ columns: 0, rows: 0 });
  });
});

describe('splitSides', () => {
  const zone = (id: string, columns = 2) => ({ id, columns });

  it('sin llamadas entre zonas, reparte el ancho', () => {
    const { top, bottom } = splitSides([zone('a', 4), zone('b'), zone('c')], []);
    expect(top).toEqual(['a']);
    expect(bottom).toEqual(['b', 'c']);
  });

  it('las que se llaman van en el mismo lado', () => {
    const { top, bottom } = splitSides(
      [zone('a'), zone('b'), zone('c'), zone('d')],
      [link('a', 'd'), link('b', 'c')],
    );
    expect(top).toEqual(['a', 'd']);
    expect(bottom).toEqual(['b', 'c']);
  });

  it('pone en medio a la que llama a las otras dos', () => {
    const { top } = splitSides(
      [zone('a', 1), zone('b', 1), zone('centro', 1)],
      [link('centro', 'a'), link('centro', 'b')],
    );
    expect(top[1]).toBe('centro');
  });

  it('con muchas zonas también reparte, y no pierde ninguna', () => {
    const zones = Array.from({ length: 30 }, (_, i) => zone(`z${i}`));
    const { top, bottom } = splitSides(zones, [link('z0', 'z29')]);
    expect(top.length + bottom.length).toBe(30);
    expect(top).toHaveLength(15);
    expect(top).toContain('z29');
  });
});
