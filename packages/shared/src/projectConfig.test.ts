import { describe, expect, it } from 'vitest';
import { correlationKeys, parseProjectConfig, ProjectConfig } from './projectConfig.js';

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
    expect(parse({ name: 'x', extraNodes: [] })).toEqual({
      ok: false,
      error: 'pulse.config.json (raíz): campo desconocido «extraNodes»',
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

describe('correlationKeys', () => {
  it('parte la ruta en nombres', () => {
    expect(correlationKeys('$.metadata.traceId')).toEqual(['metadata', 'traceId']);
  });
});
