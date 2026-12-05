import { describe, expect, it } from 'vitest';
import { buildMessage } from './envelope.js';
import { urbanMove } from './fixture.js';

const at = new Date('2026-12-05T10:42:00.000Z');
const scenario = (id: string) => {
  const s = urbanMove.scenarios.find((x) => x.id === id);
  if (!s) throw new Error(`No existe el escenario ${id}`);
  return s;
};

describe('buildMessage', () => {
  it('un paso con evento lleva el sobre completo', () => {
    const message = buildMessage(scenario('res'), 3, at, urbanMove.graph);
    expect(message).toEqual({
      eventId: 'evt-7f3a91-4',
      type: 'VehicleReserved',
      source: 'Reservas',
      schemaVersion: 1,
      correlationId: 'corr-7f3a91',
      occurredAt: '2026-12-05T10:42:00.000Z',
      payload: scenario('res').payload,
    });
  });

  it('el origen es quien publicó el evento, no quien lo reenvía', () => {
    // Paso 3 del fallo: la cola entrega RideFinished, pero lo publicó Viajes.
    const message = buildMessage(scenario('err'), 3, at, urbanMove.graph);
    expect(message).toMatchObject({ type: 'RideFinished', source: 'Viajes' });
  });

  it('un paso sin evento es una petición con el id de correlación', () => {
    const message = buildMessage(scenario('res'), 0, at, urbanMove.graph);
    expect(message).toEqual({
      request: 'HTTP POST /reservations',
      headers: { 'X-Correlation-Id': 'corr-7f3a91' },
      body: scenario('res').payload,
    });
  });

  it('falla con un paso que no existe', () => {
    expect(() => buildMessage(scenario('res'), 99, at, urbanMove.graph)).toThrow();
  });
});
