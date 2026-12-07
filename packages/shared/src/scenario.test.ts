import { describe, expect, it } from 'vitest';
import { Scenario, ScenarioStep } from './scenario.js';

const step = {
  from: 'svc-res',
  to: 'sns-res',
  transport: 'SNS Publish',
  event: 'VehicleReserved',
  status: 'ok',
  stateChange: 'AVAILABLE → RESERVED',
};

describe('ScenarioStep', () => {
  it('acepta un paso válido sin fecha', () => {
    expect(ScenarioStep.parse(step)).toEqual(step);
  });

  it('rechaza un estado desconocido', () => {
    expect(ScenarioStep.safeParse({ ...step, status: 'lost' }).success).toBe(false);
  });

  it('rechaza un paso sin origen o sin destino', () => {
    const { from: _from, ...sinOrigen } = step;
    const { to: _to, ...sinDestino } = step;
    expect(ScenarioStep.safeParse(sinOrigen).success).toBe(false);
    expect(ScenarioStep.safeParse(sinDestino).success).toBe(false);
  });
});

describe('Scenario', () => {
  it('acepta un payload de negocio', () => {
    const scenario = {
      id: 'res',
      name: 'Reservar',
      correlationId: 'corr-1',
      payload: { resourceId: 'S-0142' },
      steps: [step],
    };
    expect(Scenario.parse(scenario)).toEqual(scenario);
  });

  it('rechaza un escenario sin pasos', () => {
    const result = Scenario.safeParse({ id: 'x', name: 'X', correlationId: 'corr-1', steps: [] });
    expect(result.success).toBe(false);
  });
});
