// Los escenarios que el usuario guarda en Pulse para el proyecto abierto (ADR 0020). Solo en la app de
// escritorio: en el navegador no hay carpeta de datos, y se copian como JSON.
import type { OwnScenarios, SavedScenario } from '@pulse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { projectApi } from '../../platform.js';
import { useProjectStore } from '../../store/project.js';
import { keepUnchanged, type Edit } from './ownScenarios.js';

export type SaveEdit = (
  edit: (list: readonly SavedScenario[]) => Edit,
) => Promise<{ ok: true } | { ok: false; message: string }>;

export interface OwnScenariosState {
  list: readonly SavedScenario[];
  /** No se han podido leer: tampoco se guarda nada encima. */
  error: string | null;
  saving: boolean;
  save: SaveEdit;
}

type Loaded = { key: string; own: OwnScenarios } | { key: string; own: null };

export function useOwnScenarios(): OwnScenariosState | null {
  const name = useProjectStore((s) => s.name);
  const revision = useProjectStore((s) => s.revision);
  const key = name === null ? null : `${revision}|${name}`;
  // Lo leído lleva la clave de su proyecto: al abrir otro, lo anterior deja de valer solo.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [saving, setSaving] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    const api = projectApi();
    if (!api || key === null) return;
    let stale = false;
    api.scenarios().then(
      (own) => !stale && setLoaded({ key, own }),
      () => !stale && setLoaded({ key, own: null }),
    );
    return () => {
      stale = true;
    };
  }, [key]);

  const current = loaded?.key === key ? loaded : null;
  const own = current?.own ?? null;

  const save = useCallback<SaveEdit>(
    async (edit) => {
      const api = projectApi();
      if (!api || !own || key === null) {
        return { ok: false, message: 'No se puede guardar ahora mismo.' };
      }
      // Un ref, porque dos clics seguidos llegan antes de que React repinte `saving`.
      if (running.current) return { ok: false, message: 'Ya se está guardando.' };
      const next = edit(own.scenarios);
      if (!next.ok) return next;
      running.current = true;
      setSaving(true);
      try {
        const saved = await api.saveScenarios({ project: own.project, scenarios: next.list });
        // Si mientras tanto se ha abierto otro proyecto, lo suyo es lo que vale.
        const scenarios = keepUnchanged(own.scenarios, saved.scenarios);
        setLoaded((now) => (now?.key === key ? { key, own: { ...saved, scenarios } } : now));
        return { ok: true };
      } catch {
        return { ok: false, message: 'No se pudo guardar.' };
      } finally {
        running.current = false;
        setSaving(false);
      }
    },
    [own, key],
  );

  if (key === null || !projectApi()) return null;
  return {
    list: own?.scenarios ?? [],
    error:
      current && !own
        ? 'No se han podido leer tus escenarios de este proyecto. No se guardará nada encima.'
        : null,
    saving,
    save,
  };
}
