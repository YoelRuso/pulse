import { describe, expect, it } from 'vitest';
import { loadProject, ProjectState, projectConnection } from './state.js';

const BASE = { endpoint: 'http://localhost:4566', region: 'us-east-1' };

describe('loadProject', () => {
  it('sin fichero no hay configuración ni aviso', () => {
    expect(loadProject('mi-carpeta', null)).toEqual({ name: 'mi-carpeta', config: null });
  });

  it('el nombre del fichero gana al de la carpeta', () => {
    const load = loadProject('carpeta', JSON.stringify({ name: 'Logística' }));
    expect(load.name).toBe('Logística');
    expect(load.config).toEqual({ name: 'Logística' });
    expect(load.issue).toBeUndefined();
  });

  it('sin name en el fichero usa el de la carpeta', () => {
    expect(loadProject('carpeta', '{}').name).toBe('carpeta');
  });

  it('un JSON inválido se ignora entero con un aviso', () => {
    const load = loadProject('carpeta', '{no es json');
    expect(load.config).toBeNull();
    expect(load.name).toBe('carpeta');
    expect(load.issue).toMatch(/pulse\.config\.json/);
  });

  it('un campo desconocido invalida el fichero', () => {
    const load = loadProject('carpeta', JSON.stringify({ name: 'x', colores: [] }));
    expect(load.config).toBeNull();
    expect(load.issue).toMatch(/desconocido/);
  });

  it('un endpoint que no es local se rechaza con aviso y sin configuración', () => {
    const load = loadProject(
      'carpeta',
      JSON.stringify({ name: 'x', endpoint: 'https://sqs.eu-west-1.amazonaws.com' }),
    );
    expect(load.config).toBeNull();
    expect(load.name).toBe('carpeta');
    expect(load.issue).toMatch(/^pulse\.config\.json \(endpoint\): /);
  });

  it('un endpoint local válido se normaliza al origen', () => {
    const load = loadProject('c', JSON.stringify({ endpoint: 'http://127.0.0.1:4570/ruta/' }));
    expect(load.config?.endpoint).toBe('http://127.0.0.1:4570');
  });
});

describe('loadProject: salud de nodos propios', () => {
  const file = (...nodes: object[]) => JSON.stringify({ extraNodes: nodes });

  it('una URL de salud local se conserva con su ruta y sin fragmento', () => {
    const load = loadProject(
      'c',
      file({ id: 'api', health: 'http://localhost:8081/actuator/health#x' }, { id: 'sin-url' }),
    );
    expect(load.issue).toBeUndefined();
    expect(load.config?.extraNodes?.[0]?.health).toBe('http://localhost:8081/actuator/health');
    expect(load.config?.extraNodes?.[1]?.health).toBeUndefined();
  });

  it('una URL que no es local invalida el fichero y dice qué nodo es', () => {
    const load = loadProject(
      'carpeta',
      file(
        { id: 'a', health: 'http://localhost:8080/h' },
        { id: 'b', health: 'https://api.ejemplo.com/health' },
      ),
    );
    expect(load.config).toBeNull();
    expect(load.name).toBe('carpeta');
    expect(load.issue).toBe(
      'pulse.config.json (extraNodes.1.health): La URL debe apuntar a este equipo, no a "api.ejemplo.com"',
    );
  });

  it('una URL con usuario también se rechaza', () => {
    const load = loadProject('c', file({ id: 'a', health: 'http://yo:clave@localhost/h' }));
    expect(load.config).toBeNull();
    expect(load.issue).toMatch(/^pulse\.config\.json \(extraNodes\.0\.health\): .*usuario/);
  });
});

describe('projectConnection', () => {
  it('sin configuración o sin endpoint ni región no pide conexión', () => {
    expect(projectConnection(null, BASE)).toBeUndefined();
    expect(projectConnection(undefined, BASE)).toBeUndefined();
    expect(projectConnection({ name: 'x', include: ['a*'] }, BASE)).toBeUndefined();
  });

  it('completa con la base lo que el fichero no dice', () => {
    expect(projectConnection({ region: 'eu-south-2' }, BASE)).toEqual({
      endpoint: 'http://localhost:4566',
      region: 'eu-south-2',
    });
    expect(projectConnection({ endpoint: 'http://localhost:4570' }, BASE)).toEqual({
      endpoint: 'http://localhost:4570',
      region: 'us-east-1',
    });
  });

  it('con los dos campos usa los del fichero', () => {
    expect(
      projectConnection({ endpoint: 'http://localhost:4570', region: 'sa-east-1' }, BASE),
    ).toEqual({ endpoint: 'http://localhost:4570', region: 'sa-east-1' });
  });
});

describe('ProjectState', () => {
  it('empieza vacío o con lo inicial', () => {
    expect(new ProjectState().get()).toBeNull();
    const load = { name: 'a', config: null };
    expect(new ProjectState(load).get()).toBe(load);
  });

  it('avisa a quien escucha con el nuevo y el anterior', () => {
    const first = { name: 'a', config: null };
    const second = { name: 'b', config: null };
    const state = new ProjectState(first);
    const calls: unknown[][] = [];
    state.subscribe((next, previous) => calls.push([next, previous]));
    state.set(second);
    state.set(null);
    expect(state.get()).toBeNull();
    expect(calls).toEqual([
      [second, first],
      [null, second],
    ]);
  });

  it('quien se da de baja deja de recibir avisos', () => {
    const state = new ProjectState();
    let count = 0;
    const off = state.subscribe(() => (count += 1));
    state.set({ name: 'a', config: null });
    off();
    state.set({ name: 'b', config: null });
    expect(count).toBe(1);
  });
});
