import { ProjectConfig, type ProjectAnalysis } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import {
  buildConfig,
  edgeAvailable,
  healthProblem,
  healthUrl,
  initialDraft,
  splitHealth,
} from './wizardModel.js';

const proof = { file: 'a/application.properties', line: 1, text: 'x' };

const analysis: ProjectAnalysis = {
  name: 'urbanmove',
  endpoint: { value: 'http://localhost:4566', evidence: [proof] },
  region: { value: 'us-east-1', evidence: [proof] },
  services: [
    {
      id: 'reservas',
      label: 'Reservas',
      kind: 'container',
      tech: 'Spring Boot',
      port: 8081,
      healthPath: '/actuator/health',
      group: 'reservas',
      external: false,
      suggested: true,
      evidence: [proof],
    },
    {
      id: 'reservas-db',
      label: 'Reservas-db',
      kind: 'container',
      tech: 'PostgreSQL',
      port: 5433,
      healthPath: null,
      group: null,
      external: false,
      suggested: false,
      evidence: [proof],
    },
    {
      id: 'zones',
      label: 'Zones',
      kind: 'container',
      tech: 'Externo',
      port: 8084,
      healthPath: null,
      group: null,
      external: true,
      suggested: true,
      evidence: [proof],
    },
  ],
  edges: [
    { source: 'reservas', target: 'zones', via: 'http', evidence: [proof] },
    { source: 'reservas', target: 'reservas-events', via: 'publish', evidence: [proof] },
    { source: 'reservas-db', target: 'reservas', via: 'http', evidence: [proof] },
  ],
  scanned: { files: 10, truncated: false },
};

describe('initialDraft sin configuración previa', () => {
  const draft = initialDraft(analysis, null);

  it('marca lo que propone el análisis', () => {
    expect(draft.services.map((s) => [s.id, s.include, s.port])).toEqual([
      ['reservas', true, '8081'],
      ['reservas-db', false, '5433'],
      ['zones', true, '8084'],
    ]);
    expect(draft.endpoint).toBe('http://localhost:4566');
  });

  it('una conexión con un servicio desmarcado no cuenta', () => {
    const fromDb = draft.edges.find((e) => e.source === 'reservas-db')!;
    expect(edgeAvailable(draft, fromDb)).toBe(false);
    // Un extremo que no es un servicio es un recurso de LocalStack.
    expect(edgeAvailable(draft, draft.edges[1]!)).toBe(true);
  });

  it('buildConfig da un pulse.config.json válido con lo marcado', () => {
    const config = buildConfig(draft, null);
    expect(ProjectConfig.parse(config)).toEqual({
      endpoint: 'http://localhost:4566',
      region: 'us-east-1',
      extraNodes: [
        {
          id: 'reservas',
          label: 'Reservas',
          health: 'http://localhost:8081/actuator/health',
          group: 'reservas',
        },
        { id: 'zones', label: 'Zones' },
      ],
      extraEdges: [
        { source: 'reservas', target: 'zones' },
        { source: 'reservas', target: 'reservas-events' },
      ],
    });
  });
});

describe('initialDraft con configuración guardada', () => {
  const previous: ProjectConfig = {
    name: 'UrbanMove',
    correlationIdPath: '$.metadata.traceId',
    region: 'eu-west-1',
    extraNodes: [
      { id: 'reservas', label: 'API de reservas', health: 'http://localhost:9000/salud' },
      { id: 'web', kind: 'app', health: 'http://localhost:5173/' },
    ],
    extraEdges: [{ source: 'web', target: 'reservas' }],
  };
  const draft = initialDraft(analysis, previous);

  it('marca lo guardado con sus valores y deja lo nuevo sin marcar', () => {
    const byId = new Map(draft.services.map((s) => [s.id, s]));
    expect(byId.get('reservas')).toMatchObject({
      include: true,
      label: 'API de reservas',
      port: '9000',
      healthPath: '/salud',
    });
    expect(byId.get('zones')!.include).toBe(false);
    // Lo guardado que el análisis no encuentra se conserva.
    expect(byId.get('web')).toMatchObject({ include: true, kind: 'app', tech: 'Guardado' });
    expect(draft.region).toBe('eu-west-1');
    expect(draft.edges.find((e) => e.via === 'saved')).toMatchObject({
      source: 'web',
      target: 'reservas',
      include: true,
    });
  });

  it('conserva lo que el asistente no edita', () => {
    const config = buildConfig(draft, previous);
    expect(config).toMatchObject({ name: 'UrbanMove', correlationIdPath: '$.metadata.traceId' });
    expect(config.extraEdges).toEqual([{ source: 'web', target: 'reservas' }]);
  });
});

it('healthUrl solo con puerto válido y ruta', () => {
  expect(healthUrl({ port: '8081', healthPath: 'actuator/health' })).toBe(
    'http://localhost:8081/actuator/health',
  );
  expect(healthUrl({ port: '99999', healthPath: '/x' })).toBeUndefined();
  expect(healthUrl({ port: '8081', healthPath: ' ' })).toBeUndefined();
});

it('splitHealth tolera lo que no es una URL', () => {
  expect(splitHealth('no es url')).toEqual({ port: '', healthPath: '' });
  expect(splitHealth(undefined)).toEqual({ port: '', healthPath: '' });
});

describe('healthProblem', () => {
  const service = { include: true, port: '8085', healthPath: '/actuator/health' };

  it('con puerto y ruta no hay nada que avisar', () => {
    expect(healthProblem(service)).toBeNull();
  });

  it('avisa si hay ruta de salud y el puerto falta o no vale', () => {
    expect(healthProblem({ ...service, port: ' ' })).toMatch(/Falta el puerto/);
    expect(healthProblem({ ...service, port: '80a' })).toMatch(/no es válido/);
  });

  it('sin ruta de salud, o sin incluir el servicio, el puerto da igual', () => {
    expect(healthProblem({ ...service, port: '', healthPath: '' })).toBeNull();
    expect(healthProblem({ ...service, port: '', include: false })).toBeNull();
  });
});
