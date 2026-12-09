// Pestaña Archivos del panel del proyecto: abrir una carpeta y recorrerla. Solo en la app de
// escritorio; en la web explica que hace falta la app.
import type { DirEntry } from '@pulse/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { projectApi, type ProjectApi } from '../../platform.js';
import { CANVAS_TAB, useProjectStore } from '../../store/project.js';
import { EmptyFeature } from '../workbench/EmptyFeature.js';
import { FilesIcon } from '../workbench/icons.js';
import { FileTree } from './FileTree.js';

type Listings = ReadonlyMap<string, readonly DirEntry[]>;
const EMPTY: Listings = new Map();

const button =
  'rounded-md border border-line bg-surface px-2.5 py-1 text-[12px] font-semibold text-soft transition-colors hover:text-ink disabled:opacity-50';

export function FilesTab() {
  const api = useMemo(() => projectApi(), []);
  if (!api) {
    return (
      <EmptyFeature
        icon={<FilesIcon />}
        title="Archivos del proyecto"
        desktopText="Abre la carpeta de un proyecto para ver sus archivos, solo en lectura."
      />
    );
  }
  return <ProjectFiles api={api} />;
}

function ProjectFiles({ api }: { api: ProjectApi }) {
  const name = useProjectStore((s) => s.name);
  const expanded = useProjectStore((s) => s.expanded);
  const revision = useProjectStore((s) => s.revision);
  const activeTab = useProjectStore((s) => s.activeTab);
  const setProject = useProjectStore((s) => s.setProject);
  const setExpanded = useProjectStore((s) => s.setExpanded);
  const openFile = useProjectStore((s) => s.openFile);
  const reload = useProjectStore((s) => s.reload);
  // Lo leído va etiquetado con el proyecto y la recarga: al cambiar cualquiera de los dos, lo
  // anterior deja de valer sin tener que vaciarlo.
  const key = `${name ?? ''}#${revision}`;
  const [loaded, setLoaded] = useState<{ key: string; listings: Listings; error: string | null }>({
    key: '',
    listings: new Map(),
    error: null,
  });
  const listings = loaded.key === key ? loaded.listings : EMPTY;
  const error = loaded.key === key ? loaded.error : null;
  const [checked, setChecked] = useState(false);

  const load = useCallback(
    (dir: string) =>
      api.list(dir).then(
        ({ entries }) =>
          setLoaded((prev) => ({
            key,
            listings: new Map(prev.key === key ? prev.listings : []).set(dir, entries),
            error: prev.key === key ? prev.error : null,
          })),
        () =>
          setLoaded((prev) => ({
            key,
            listings: prev.key === key ? prev.listings : new Map(),
            error: 'No se pudo leer la carpeta.',
          })),
      ),
    [api, key],
  );
  const setError = (message: string) =>
    setLoaded((prev) => ({
      key,
      listings: prev.key === key ? prev.listings : new Map(),
      error: message,
    }));

  // ¿Hay un proyecto abierto (el último que se usó)?
  useEffect(() => {
    api.current().then(
      (info) => {
        setProject(info?.name ?? null);
        setChecked(true);
      },
      () => setChecked(true),
    );
  }, [api, setProject]);

  // Al cambiar de proyecto o recargar se vuelve a leer la raíz y lo desplegado.
  useEffect(() => {
    if (name === null) return;
    void load('');
    for (const dir of useProjectStore.getState().expanded) void load(dir);
  }, [name, revision, load]);

  const choose = () => {
    api.open().then(
      (info) => {
        if (!info) return;
        setProject(info.name);
        // Puede ser otra carpeta con el mismo nombre: se vuelve a leer todo.
        reload();
      },
      () => setError('No se pudo abrir la carpeta.'),
    );
  };

  if (!checked) return <p className="p-4 text-[13px] text-muted">Comprobando el proyecto…</p>;

  if (name === null) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-surface text-muted">
          <FilesIcon />
        </span>
        <h3 className="text-[13px] font-semibold text-ink">Archivos del proyecto</h3>
        <p className="max-w-64 text-[13px] text-muted">
          Abre la carpeta del proyecto que observas para ver sus archivos. Pulse solo los lee.
        </p>
        <button
          type="button"
          onClick={choose}
          className="rounded-lg bg-accent px-3.5 py-1.5 text-[13px] font-bold text-canvas transition-[filter] hover:brightness-110"
        >
          Abrir proyecto
        </button>
        {error && <p className="text-[12px] text-err">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold" title={name}>
          {name}
        </p>
        <button
          type="button"
          className={button}
          // También vuelve a leer el `pulse.config.json` del proyecto (ADR 0013).
          onClick={() => void api.reload().finally(reload)}
        >
          Recargar
        </button>
        <button type="button" className={button} onClick={choose}>
          Abrir otro…
        </button>
      </div>
      {error && (
        <p role="alert" className="px-3 py-2 text-[12px] text-err">
          {error}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {listings.has('') ? (
          <FileTree
            label={`Archivos de ${name}`}
            listings={listings}
            expanded={expanded}
            activeFile={activeTab === CANVAS_TAB ? null : activeTab}
            onExpand={(dir) => {
              setExpanded(dir, true);
              if (!listings.has(dir)) void load(dir);
            }}
            onCollapse={(dir) => setExpanded(dir, false)}
            onOpen={openFile}
          />
        ) : (
          <p className="p-3 text-[13px] text-muted">Leyendo la carpeta…</p>
        )}
      </div>
    </div>
  );
}
