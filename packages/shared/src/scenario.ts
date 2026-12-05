// Escenarios del modo simulación: recorridos de ejemplo que el front reproduce sin LocalStack.
import { z } from 'zod';
import { Graph, Hop } from './model.js';

// Un paso es un salto sin fecha ni mensaje: el reproductor los pone al emitirlo.
export const ScenarioStep = Hop.omit({ at: true, correlationId: true, message: true }).extend({
  note: z.string().optional(), // explicación para quien mira la demo
});
export type ScenarioStep = z.infer<typeof ScenarioStep>;

export const Scenario = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  correlationId: z.string().min(1),
  /** Datos de negocio de la ejecución, que viajan como payload de cada mensaje. */
  payload: z.record(z.string(), z.unknown()).optional(),
  steps: z.array(ScenarioStep).min(1),
});
export type Scenario = z.infer<typeof Scenario>;

export const SimulationFixture = z.object({
  name: z.string().min(1),
  graph: Graph,
  scenarios: z.array(Scenario).min(1),
});
export type SimulationFixture = z.infer<typeof SimulationFixture>;
