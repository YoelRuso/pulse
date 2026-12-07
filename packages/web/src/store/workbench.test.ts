import { describe, expect, it } from 'vitest';
import {
  effectiveSideView,
  INITIAL_WORKBENCH,
  workbenchReducers,
  type WorkbenchState,
} from './workbench.js';

const state = (patch: Partial<WorkbenchState> = {}): WorkbenchState => ({
  ...INITIAL_WORKBENCH,
  ...patch,
});

describe('toggleSideView', () => {
  it('pulsar la vista abierta pliega el panel', () => {
    expect(workbenchReducers.toggleSideView(state(), 'scenarios')).toEqual({ sideOpen: false });
  });

  it('pulsar otra vista la muestra sin plegar', () => {
    expect(workbenchReducers.toggleSideView(state(), 'resources')).toEqual({
      sideView: 'resources',
      sideOpen: true,
    });
  });

  it('con el panel plegado, cualquier vista lo abre', () => {
    const closed = state({ sideOpen: false });
    expect(workbenchReducers.toggleSideView(closed, 'scenarios')).toEqual({
      sideView: 'scenarios',
      sideOpen: true,
    });
  });
});

describe('showDetail', () => {
  it('abre el panel del proyecto en la pestaña Detalle', () => {
    expect(workbenchReducers.showDetail()).toEqual({ projectOpen: true, projectTab: 'detail' });
  });
});

describe('focusNode', () => {
  it('cambia la secuencia aunque se pida el mismo nodo otra vez', () => {
    const first = { ...state(), ...workbenchReducers.focusNode(state(), 'dlq') };
    const second = workbenchReducers.focusNode(first, 'dlq');
    expect(first.focusNodeId).toBe('dlq');
    expect(second.focusSeq).toBe(first.focusSeq + 1);
  });
});

describe('effectiveSideView', () => {
  it('una vista que la fuente no ofrece deja ver los recursos', () => {
    expect(effectiveSideView('scenarios', ['connection'])).toBe('resources');
    expect(effectiveSideView('scenarios', ['scenarios'])).toBe('scenarios');
    expect(effectiveSideView('connection', ['scenarios'])).toBe('resources');
    expect(effectiveSideView('resources', [])).toBe('resources');
  });
});

describe('restore', () => {
  it('recupera la forma de repartir guardada', () => {
    expect(workbenchReducers.restore({ layoutMode: 'domain' }, state()).layoutMode).toBe('domain');
  });

  it('ignora una forma de repartir que no existe', () => {
    expect(workbenchReducers.restore({ layoutMode: 'circular' }, state()).layoutMode).toBe('kind');
  });

  it('recupera la conexión guardada e ignora una que no es válida', () => {
    const c = { endpoint: 'http://localhost:4567', region: 'eu-south-2' };
    expect(workbenchReducers.restore({ savedConnection: c }, state()).savedConnection).toEqual(c);
    expect(
      workbenchReducers.restore({ savedConnection: { endpoint: 'x' } }, state()).savedConnection,
    ).toBeNull();
  });

  it('recupera el modo En vivo e ignora un modo que no existe', () => {
    expect(workbenchReducers.restore({ dataSource: 'live' }, state()).dataSource).toBe('live');
    expect(workbenchReducers.restore({ dataSource: 'replay' }, state()).dataSource).toBe(
      'simulation',
    );
  });
});
