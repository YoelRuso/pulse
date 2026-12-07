// Construye el mensaje que viaja en cada salto simulado, para que el inspector lo pinte igual
// que pintará un mensaje real. Los nombres de campo del sobre siguen la maqueta y son
// provisionales hasta que se decida el sobre común de UrbanMove.
import type { Graph, Scenario } from '@pulse/shared';

export interface EventEnvelope {
  eventId: string;
  type: string;
  source: string;
  schemaVersion: number;
  correlationId: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

export interface RequestMessage {
  request: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export function buildMessage(
  scenario: Scenario,
  index: number,
  at: Date,
  graph: Graph,
): EventEnvelope | RequestMessage {
  const step = scenario.steps[index];
  if (!step) throw new Error(`Paso ${index} fuera del escenario ${scenario.id}`);
  const payload = scenario.payload ?? {};

  if (!step.event) {
    return {
      request: step.transport,
      headers: { 'X-Correlation-Id': scenario.correlationId },
      body: payload,
    };
  }

  // El origen del evento es quien lo publicó por primera vez, no el último que lo reenvió.
  const publisher = scenario.steps.find((s) => s.event === step.event)?.from ?? step.from;
  const source = graph.nodes.find((n) => n.id === publisher)?.label ?? publisher;

  return {
    eventId: `evt-${scenario.correlationId.replace(/^corr-/, '')}-${index + 1}`,
    type: step.event,
    source,
    schemaVersion: 1,
    correlationId: scenario.correlationId,
    occurredAt: at.toISOString(),
    payload,
  };
}
