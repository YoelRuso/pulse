// Formas de repartir el grafo en el lienzo. Va aparte de `layout.ts` para que el almacén de la
// mesa de trabajo pueda guardar la elección sin cargar ELK.

/**
 * - `kind`: columnas fijas por tipo de recurso. Se lee igual en cualquier proyecto.
 * - `flow`: cada recurso justo después de quien le envía mensajes. Menos cruces.
 * - `domain`: como `flow`, pero dentro de una caja por dominio (el `group` de cada nodo).
 * - `service`: una caja por servicio, con subcajas para lo que publica, sus colas y sus DLQ
 *   (`serviceGroups.ts`, ADR 0015).
 * - `events`: los tópicos y las colas en un bus en medio, y encima y debajo una zona por dominio
 *   (`eventMap.ts`, ADR 0019).
 */
export const LAYOUT_MODES = ['kind', 'flow', 'domain', 'service', 'events'] as const;
export type LayoutMode = (typeof LAYOUT_MODES)[number];

export const LAYOUT_LABELS: Record<LayoutMode, { name: string; hint: string }> = {
  kind: { name: 'Por tipo', hint: 'Columnas fijas por tipo de recurso' },
  flow: { name: 'Por recorrido', hint: 'Cada recurso después de quien le envía mensajes' },
  domain: { name: 'Por dominio', hint: 'Los recursos agrupados en cajas por dominio' },
  service: {
    name: 'Por servicio',
    hint: 'Cada servicio con lo que publica, las colas que lee y sus DLQ',
  },
  events: {
    name: 'Por eventos',
    hint: 'Quién publica y quién escucha, con el bus de eventos en medio',
  },
};

export function isLayoutMode(value: unknown): value is LayoutMode {
  return LAYOUT_MODES.some((m) => m === value);
}
