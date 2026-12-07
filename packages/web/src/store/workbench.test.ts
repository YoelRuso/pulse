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
  it('sin escenarios se ven los recursos', () => {
    expect(effectiveSideView('scenarios', false)).toBe('resources');
    expect(effectiveSideView('scenarios', true)).toBe('scenarios');
    expect(effectiveSideView('resources', false)).toBe('resources');
  });
});

describe('restore', () => {
  it('recupera la forma de repartir guardada', () => {
    expect(workbenchReducers.restore({ layoutMode: 'domain' }, state()).layoutMode).toBe('domain');
  });

  it('ignora una forma de repartir que no existe', () => {
    expect(workbenchReducers.restore({ layoutMode: 'circular' }, state()).layoutMode).toBe('kind');
  });

  it('recupera el modo En vivo e ignora un modo que no existe', () => {
    expect(workbenchReducers.restore({ dataSource: 'live' }, state()).dataSource).toBe('live');
    expect(workbenchReducers.restore({ dataSource: 'replay' }, state()).dataSource).toBe(
      'simulation',
    );
  });
});
