import { describe, expect, it } from 'vitest';
import {
  correlationKeys,
  extraNodeId,
  isExtraNodeId,
  parseProjectConfig,
  ProjectConfig,
} from './projectConfig.js';

const parse = (value: unknown) => parseProjectConfig(JSON.stringify(value));

describe('parseProjectConfig', () => {
  it('acepta un fichero completo', () => {
    const result = parse({
      $schema: 'https://example.test/schema.json',
      name: 'UrbanMove',
      endpoint: 'http://localhost:4566',
      region: 'eu-south-2',
      include: ['urbanmove-*', 'reservas-events'],
      groups: { Reservas: ['reservas-*'] },
      correlationIdPath: '$.metadata.traceId',
    });
    expect(result.ok).toBe(true);
  });

  it('acepta un fichero vacío: todo es opcional', () => {
    expect(parse({})).toEqual({ ok: true, config: {} });
  });

  it('dice qué campo desconoce en vez de ignorarlo', () => {
    expect(parse({ name: 'x', scenarios: './pulse' })).toEqual({
      ok: false,
      error: 'pulse.config.json (raíz): campo desconocido «scenarios»',
    });
  });

  it('explica un JSON roto', () => {
    expect(parseProjectConfig('{ "name": ')).toEqual({
      ok: false,
      error: 'pulse.config.json no es un JSON válido',
    });
  });

  it('señala el campo que falla', () => {
    const result = parse({ region: 'Europa' });
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error).toMatch(/^pulse\.config\.json \(region\): Región no válida/);
  });

  it.each(['$', '$.', 'metadata.traceId', '$.items[0]', '$..id', "$['a']"])(
    'rechaza la ruta de correlación %s',
    (path) => expect(parse({ correlationIdPath: path }).ok).toBe(false),
  );

  it.each(['reservas-*', 'arn:aws:sns:us-east-1:000000000000:pedidos', 'cola.fifo'])(
    'acepta el patrón %s',
    (pattern) => expect(parse({ include: [pattern] }).ok).toBe(true),
  );

  it.each(['', 'con espacio', 'a?b', String.raw`a\b`])('rechaza el patrón «%s»', (p) =>
    expect(parse({ include: [p] }).ok).toBe(false),
  );

  it('rechaza un endpoint que no es http', () => {
    expect(parse({ endpoint: 'file:///etc/passwd' }).ok).toBe(false);
  });

  it('quita los espacios del nombre y del dominio', () => {
    expect(ProjectConfig.parse({ name: '  UrbanMove ', groups: { ' Viajes ': ['v-*'] } })).toEqual({
      name: 'UrbanMove',
      groups: { Viajes: ['v-*'] },
    });
  });
});

describe('nodos y conexiones propios', () => {
  const node = (id: string, extra: object = {}) => ({ id, ...extra });

  it('acepta un nodo completo y uno solo con id', () => {
    const result = parse({
      extraNodes: [
        node('api', {
          kind: 'app',
          label: 'API de pagos',
          health: 'http://localhost:8080/health',
          group: 'Pagos',
        }),
        node('db'),
      ],
      extraEdges: [{ source: 'api', target: 'db' }],
    });
    expect(result.ok).toBe(true);
  });

  it.each(['', 'con espacio', 'a/b', 'ñandú', 'a'.repeat(65)])('rechaza el id «%s»', (id) =>
    expect(parse({ extraNodes: [node(id)] }).ok).toBe(false),
  );

  it.each(['a', 'a.b_c-D9', 'a'.repeat(64)])('acepta el id «%s»', (id) =>
    expect(parse({ extraNodes: [node(id)] }).ok).toBe(true),
  );

  it('rechaza un tipo que no es container ni app', () => {
    expect(parse({ extraNodes: [node('a', { kind: 'queue' })] }).ok).toBe(false);
  });

  it.each(['ftp://localhost/health', 'file:///etc/passwd', 'no es url', 'localhost:8080'])(
    'rechaza la URL de salud %s',
    (health) => expect(parse({ extraNodes: [node('a', { health })] }).ok).toBe(false),
  );

  it('rechaza un campo desconocido en un nodo', () => {
    const result = parse({ extraNodes: [node('a', { color: 'rojo' })] });
    expect(result).toEqual({
      ok: false,
      error: 'pulse.config.json (extraNodes.0): campo desconocido «color»',
    });
  });

  it('rechaza dos nodos con el mismo id', () => {
    const result = parse({ extraNodes: [node('a'), node('b'), node('a')] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Hay dos nodos con el mismo id/);
  });

  it('admite 50 nodos y rechaza 51', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => node(`n${i}`));
    expect(parse({ extraNodes: many(50) }).ok).toBe(true);
    expect(parse({ extraNodes: many(51) }).ok).toBe(false);
  });

  it('admite 200 conexiones y rechaza 201', () => {
    const many = (n: number) => Array.from({ length: n }, () => ({ source: 'a', target: 'b' }));
    expect(parse({ extraEdges: many(200) }).ok).toBe(true);
    expect(parse({ extraEdges: many(201) }).ok).toBe(false);
  });

  it('rechaza una conexión sin extremo, con extremo vacío o con campos de más', () => {
    expect(parse({ extraEdges: [{ source: 'a' }] }).ok).toBe(false);
    expect(parse({ extraEdges: [{ source: '', target: 'b' }] }).ok).toBe(false);
    expect(parse({ extraEdges: [{ source: 'a', target: 'b', label: 'x' }] }).ok).toBe(false);
  });

  it('quita los espacios de la etiqueta y rechaza una vacía', () => {
    const parsed = ProjectConfig.parse({ extraNodes: [node('a', { label: '  API ' })] });
    expect(parsed.extraNodes?.[0]?.label).toBe('API');
    expect(parse({ extraNodes: [node('a', { label: '   ' })] }).ok).toBe(false);
  });
});

describe('extraNodeId', () => {
  it('prefija el id y se reconoce con isExtraNodeId', () => {
    expect(extraNodeId('api')).toBe('pulse:node/api');
    expect(isExtraNodeId(extraNodeId('api'))).toBe(true);
  });

  it('un ARN o una URL de cola no son nodos propios', () => {
    expect(isExtraNodeId('arn:aws:sqs:sa-east-1:210987654321:q')).toBe(false);
    expect(isExtraNodeId('http://localhost:4566/000000000000/q')).toBe(false);
    expect(isExtraNodeId('')).toBe(false);
  });
});

describe('correlationKeys', () => {
  it('parte la ruta en nombres', () => {
    expect(correlationKeys('$.metadata.traceId')).toEqual(['metadata', 'traceId']);
  });
});
