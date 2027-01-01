// Lógica pura de los escenarios que guarda el usuario (ADR 0020): pasar el formulario de una acción a
// un paso y cambiar la lista. Cada cambio se valida con el mismo esquema que el fichero.
import {
  resolveTarget,
  SavedScenarios,
  ScenarioAction,
  type GraphNode,
  type SavedScenario,
} from '@pulse/shared';
import { formFields, type FormSpec, type Values } from './actionForm.js';

/**
 * El JSON de un texto, para que el escenario se lea bien al copiarlo. Si al volver a escribirlo
 * cambiaría algo más que los espacios (un número enorme, una clave repetida), se queda como texto.
 */
export function readableContent(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    const compact = text.replace(/("(?:[^"\\]|\\.)*")|\s+/g, '$1');
    const same = typeof value === 'object' && value !== null && JSON.stringify(value) === compact;
    // Al validarlo, Zod quita una clave `__proto__`: como texto se envía tal cual.
    return same && !Object.hasOwn(value, '__proto__') ? value : text;
  } catch {
    return text;
  }
}

const CONTENT_FIELDS = new Set(['body', 'payload', 'detail']);

export type BuiltStep = { ok: true; step: ScenarioAction } | { ok: false; message: string };

/** El paso que hace lo mismo que el formulario. El destino va por su nombre si no hay duda. */
export function buildStep(
  spec: FormSpec,
  node: GraphNode,
  values: Values,
  nodes: readonly GraphNode[],
): BuiltStep {
  const byName = resolveTarget({ action: spec.action, target: node.label }, nodes);
  const fields = Object.entries(formFields(spec, values)).map(([name, value]) => [
    name,
    CONTENT_FIELDS.has(name) ? readableContent(String(value)) : value,
  ]);
  const parsed = ScenarioAction.safeParse({
    action: spec.action,
    target: byName.ok && byName.id === node.id ? node.label : node.id,
    ...Object.fromEntries(fields),
  });
  return parsed.success
    ? { ok: true, step: parsed.data }
    : { ok: false, message: parsed.error.issues[0]?.message ?? 'Paso no válido' };
}

export type Edit = { ok: true; list: SavedScenario[] } | { ok: false; message: string };
type Scenarios = readonly SavedScenario[];

function checked(list: Scenarios): Edit {
  const parsed = SavedScenarios.safeParse(list);
  return parsed.success
    ? { ok: true, list: parsed.data }
    : { ok: false, message: parsed.error.issues[0]?.message ?? 'Escenario no válido' };
}

/**
 * La lista nueva con los objetos de antes donde nada ha cambiado. La ejecución de un escenario se
 * reconoce por su objeto: guardar otro no tiene que borrar lo que pasó con este.
 */
export function keepUnchanged(before: Scenarios, next: Scenarios): SavedScenario[] {
  const known = new Map(before.map((s) => [JSON.stringify(s), s]));
  return next.map((s) => known.get(JSON.stringify(s)) ?? s);
}

const change = (list: Scenarios, name: string, next: (s: SavedScenario) => SavedScenario): Edit =>
  list.some((s) => s.name === name)
    ? checked(list.map((s) => (s.name === name ? next(s) : s)))
    : { ok: false, message: `Ya no existe «${name}»` };

export const scenarioEdits = {
  create: (list: Scenarios, name: string, step: ScenarioAction): Edit =>
    checked([...list, { name, steps: [step] }]),
  append: (list: Scenarios, name: string, step: ScenarioAction): Edit =>
    change(list, name, (s) => ({ ...s, steps: [...s.steps, step] })),
  rename: (list: Scenarios, name: string, next: string): Edit =>
    change(list, name, (s) => ({ ...s, name: next })),
  /** Cambia el paso con el de antes (`-1`) o el de después (`1`). En los extremos no hace nada. */
  moveStep: (list: Scenarios, name: string, index: number, by: -1 | 1): Edit =>
    change(list, name, (s) => {
      const steps = [...s.steps];
      const from = steps[index];
      const to = steps[index + by];
      if (!from || !to) return s;
      steps[index] = to;
      steps[index + by] = from;
      return { ...s, steps };
    }),
  removeStep: (list: Scenarios, name: string, index: number): Edit =>
    change(list, name, (s) => ({ ...s, steps: s.steps.filter((_, i) => i !== index) })),
  remove: (list: Scenarios, name: string): Edit => checked(list.filter((s) => s.name !== name)),
};
