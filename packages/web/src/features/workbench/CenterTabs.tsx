// Pestañas de la zona central: el lienzo y los archivos abiertos. Sin archivos abiertos no se ven
// (la demo web nunca los tiene). Las pestañas siguen el patrón ARIA; el botón de cerrar va fuera
// de la pestaña para no anidar controles, y Supr cierra la pestaña enfocada.
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { CANVAS_TAB, useProjectStore } from '../../store/project.js';
import { FileViewer } from '../files/FileViewer.js';

const fileName = (path: string) => path.split('/').at(-1) ?? path;
const tabId = (id: string) => `center-tab-${encodeURIComponent(id)}`;
const panelId = (id: string) => `center-panel-${encodeURIComponent(id)}`;

export function CenterTabs({ children }: { children: ReactNode }) {
  const openFiles = useProjectStore((s) => s.openFiles);
  const activeTab = useProjectStore((s) => s.activeTab);
  const setActiveTab = useProjectStore((s) => s.setActiveTab);
  const closeFile = useProjectStore((s) => s.closeFile);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const tabs = [CANVAS_TAB, ...openFiles];
  const showBar = openFiles.length > 0;
  const active = showBar ? activeTab : CANVAS_TAB;

  const focusTab = (id: string | undefined) => {
    if (!id) return;
    setActiveTab(id);
    requestAnimationFrame(() => refs.current.get(id)?.focus());
  };

  const onKeyDown = (event: KeyboardEvent, id: string) => {
    const index = tabs.indexOf(id);
    const moves: Record<string, number> = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    if (event.key in moves) {
      event.preventDefault();
      focusTab(tabs[moves[event.key] ?? 0]);
    } else if (event.key === 'Delete' && id !== CANVAS_TAB) {
      event.preventDefault();
      closeFile(id);
      focusTab(useProjectStore.getState().activeTab);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {showBar && (
        <div
          role="tablist"
          aria-label="Lienzo y archivos abiertos"
          className="flex shrink-0 overflow-x-auto border-b border-line bg-panel"
        >
          {tabs.map((id) => {
            const selected = id === active;
            const label = id === CANVAS_TAB ? 'Lienzo' : fileName(id);
            return (
              <div
                key={id}
                className={`group flex shrink-0 items-center border-r border-line ${selected ? 'bg-canvas' : ''}`}
                onAuxClick={(e) => {
                  // Clic con la rueda: cerrar, como en los editores.
                  if (e.button === 1 && id !== CANVAS_TAB) closeFile(id);
                }}
              >
                <button
                  ref={(el) => {
                    if (el) refs.current.set(id, el);
                    else refs.current.delete(id);
                  }}
                  type="button"
                  role="tab"
                  id={tabId(id)}
                  aria-selected={selected}
                  aria-controls={panelId(id)}
                  tabIndex={selected ? 0 : -1}
                  title={id === CANVAS_TAB ? undefined : id}
                  onClick={() => setActiveTab(id)}
                  onKeyDown={(e) => onKeyDown(e, id)}
                  className={`border-t-2 py-2 pr-2 pl-3 text-[13px] ${selected ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-soft'} ${id === CANVAS_TAB ? 'pr-3 font-semibold' : 'font-mono text-[12px]'}`}
                >
                  {label}
                </button>
                {id !== CANVAS_TAB && (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={`Cerrar ${label}`}
                    title={`Cerrar ${label} (Supr)`}
                    onClick={() => closeFile(id)}
                    className="mr-1.5 grid h-5 w-5 place-items-center rounded text-[13px] text-muted hover:bg-surface hover:text-ink"
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* El lienzo sigue montado aunque se vea un archivo, para no perder su estado. */}
      <div
        role={showBar ? 'tabpanel' : undefined}
        id={panelId(CANVAS_TAB)}
        aria-labelledby={showBar ? tabId(CANVAS_TAB) : undefined}
        hidden={active !== CANVAS_TAB}
        className="flex min-h-0 flex-1 flex-col"
      >
        {children}
      </div>
      {openFiles.map((path) => (
        <div
          key={path}
          role="tabpanel"
          id={panelId(path)}
          aria-labelledby={tabId(path)}
          hidden={active !== path}
          className="flex min-h-0 flex-1 flex-col"
        >
          <FileViewer path={path} />
        </div>
      ))}
    </div>
  );
}
