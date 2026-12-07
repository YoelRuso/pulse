import type { ReactNode } from 'react';
import type { SourceView } from '../../store/workbench.js';

/** Contenido de las vistas del panel izquierdo que pone cada fuente de datos. */
export type SourceViews = Partial<Record<SourceView, ReactNode>>;

const ORDER: readonly SourceView[] = ['scenarios', 'executions', 'connection'];

/** Las vistas que la fuente ofrece, en el orden de la barra de actividad. */
export function availableViews(views: SourceViews): SourceView[] {
  return ORDER.filter((v) => views[v] !== undefined);
}
