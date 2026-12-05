// Escenarios del modo simulación: recorridos de ejemplo que el front reproduce sin LocalStack.
import { z } from 'zod';
import { Graph, Hop } from './model.js';

// Un paso es un salto sin fecha: la hora la pone el reproductor al emitirlo.
export const ScenarioStep = Hop.omit({ at: true, correlationId: true }).extend({
  note: z.string().optional(), // explicación para quien mira la demo
  stateChange: z.string().optional(), // p. ej. 'AVAILABLE → RESERVED'
});
export type ScenarioStep = z.infer<typeof ScenarioStep>;

export const Scenario = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  correlationId: z.string().min(1),
  steps: z.array(ScenarioStep).min(1),
});
export type Scenario = z.infer<typeof Scenario>;

export const SimulationFixture = z.object({
  name: z.string().min(1),
  graph: Graph,
  scenarios: z.array(Scenario).min(1),
});
export type SimulationFixture = z.infer<typeof SimulationFixture>;
