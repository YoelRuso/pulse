// Asistente de configuración del proyecto abierto (ADR 0014). Enseña lo que el análisis ha
// encontrado en la carpeta, con el fichero y la línea de donde sale, y deja marcar y corregir
// antes de guardar. Lo guardado vive en Pulse; «Exportar» lo escribe como `pulse.config.json` en
// la raíz del proyecto, y pregunta antes de sustituir uno que ya exista.
import {
  ProjectConfig,
  type Evidence,
  type ProjectAnalysis,
  type ProjectConfigStatus,
} from '@pulse/shared';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { projectApi } from '../../platform.js';
import { useProjectStore } from '../../store/project.js';
import { useWorkbenchStore } from '../../store/workbench.js';
import { ScreenHeader } from './ScreenHeader.js';
import {
  buildConfig,
  edgeAvailable,
  healthProblem,
  initialDraft,
  type EdgeDraft,
  type ServiceDraft,
  type WizardDraft,
} from './wizardModel.js';

const VIA_LABEL: Record<EdgeDraft['via'], string> = {
  http: 'HTTP',
  publish: 'publica',
  consume: 'consume',
  saved: 'guardada',
};

const input =
  'rounded-md border border-line bg-canvas px-2 py-1 text-[13px] text-ink placeholder:text-muted/70 focus-visible:border-accent focus-visible:outline-none disabled:opacity-50';
const button =
  'rounded-md border border-line px-3.5 py-1.5 text-[13px] font-semibold text-soft transition-colors hover:border-accent/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50';
const primary =
  'rounded-md bg-accent px-3.5 py-1.5 text-[13px] font-semibold text-canvas transition-colors hover:bg-accent/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50';

/** De dónde sale una propuesta: el fichero, la línea y lo que pone. */
function Proof({ evidence }: { evidence: Evidence[] }) {
  if (evidence.length === 0) return null;
  return (
    <details className="mt-1 text-[12px]">
      <summary className="cursor-pointer text-muted select-none hover:text-soft">
        De dónde sale ({evidence.length})
      </summary>
      <ul className="mt-1 flex flex-col gap-1 border-l border-line pl-3">
        {evidence.map((e, i) => (
          <li key={i}>
            <span className="font-mono text-[11px] text-accent">
              {e.file}
              {e.line !== undefined && `:${e.line}`}
            </span>
            {e.text && (
              <code className="block truncate font-mono text-[11px] text-soft">{e.text}</code>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const id = `wizard-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section aria-labelledby={id} className="rounded-lg border border-line bg-panel">
      <header className="border-b border-line px-4 py-3">
        <h3 id={id} className="font-semibold text-ink">
          {title}
        </h3>
        {hint && <p className="mt-0.5 text-[12px] text-muted">{hint}</p>}
      </header>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

function ServiceRow({
  service,
  onChange,
}: {
  service: ServiceDraft;
  onChange: (patch: Partial<ServiceDraft>) => void;
}) {
  const off = !service.include;
  const problem = healthProblem(service);
  const problemId = useId();
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input
          type="checkbox"
          checked={service.include}
          onChange={(e) => onChange({ include: e.target.checked })}
          aria-label={`Incluir ${service.label}`}
          className="h-4 w-4 accent-[var(--color-accent)]"
        />
        <input
          value={service.label}
          onChange={(e) => onChange({ label: e.target.value })}
          disabled={off}
          aria-label={`Nombre de ${service.id}`}
          className={`${input} w-44 font-semibold`}
        />
        {!service.external && (
          <span className="rounded-full bg-surface px-2 py-px text-[11px] text-soft">
            {service.tech}
          </span>
        )}
        {service.external && (
          <span
            className="rounded-full bg-warn/15 px-2 py-px text-[11px] text-warn"
            title="No está en el repositorio: solo se sabe que alguien lo llama"
          >
            Externo
          </span>
        )}
        <span className="ml-auto flex items-center gap-2 text-[12px] text-muted">
          <label className="flex items-center gap-1.5">
            Puerto
            <input
              value={service.port}
              onChange={(e) => onChange({ port: e.target.value })}
              disabled={off}
              inputMode="numeric"
              placeholder="—"
              aria-describedby={problem ? problemId : undefined}
              className={`${input} w-16 font-mono`}
            />
          </label>
          <label className="flex items-center gap-1.5">
            Salud
            <input
              value={service.healthPath}
              onChange={(e) => onChange({ healthPath: e.target.value })}
              disabled={off}
              placeholder="sin comprobar"
              className={`${input} w-40 font-mono`}
            />
          </label>
          <label className="flex items-center gap-1.5">
            Dominio
            <input
              value={service.group}
              onChange={(e) => onChange({ group: e.target.value })}
              disabled={off}
              placeholder="automático"
              className={`${input} w-28`}
            />
          </label>
        </span>
      </div>
      <div className="pl-7">
        {problem && (
          <p id={problemId} className="mt-1.5 text-[12px] text-warn">
            {problem}
          </p>
        )}
        <Proof evidence={service.evidence} />
      </div>
    </li>
  );
}

export function ConfigWizard() {
  const api = useMemo(() => projectApi(), []);
  const name = useProjectStore((s) => s.name);
  const reloadProject = useProjectStore((s) => s.reload);
  const setWizardOpen = useWorkbenchStore((s) => s.setWizardOpen);
  const [status, setStatus] = useState<ProjectConfigStatus | null>(null);
  const [analysis, setAnalysis] = useState<ProjectAnalysis | null>(null);
  const [draft, setDraft] = useState<WizardDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exportState, setExportState] = useState<'idle' | 'confirm' | 'written'>('idle');

  useEffect(() => {
    if (!api) return;
    let alive = true;
    Promise.all([api.config(), api.analyze()]).then(
      ([s, a]) => {
        if (!alive) return;
        setStatus(s);
        setAnalysis(a);
        setDraft(initialDraft(a, s.source === 'pulse' ? s.config : null));
        setSaved(s.source === 'pulse');
      },
      () => alive && setError('No se pudo analizar la carpeta del proyecto.'),
    );
    return () => {
      alive = false;
    };
  }, [api]);

  if (!api) return null;
  const close = () => setWizardOpen(false);
  const previous = status?.source === 'pulse' ? status.config : null;
  const config = draft ? buildConfig(draft, previous) : null;
  const check = config ? ProjectConfig.safeParse(config) : null;
  const problem = check && !check.success ? check.error.issues[0] : null;

  const update = (fn: (d: WizardDraft) => WizardDraft) => {
    setDraft((d) => (d ? fn(d) : d));
    setSaved(false);
    setExportState('idle');
  };
  const patchService = (id: string, patch: Partial<ServiceDraft>) =>
    update((d) => ({
      ...d,
      services: d.services.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  const toggleEdge = (key: string, include: boolean) =>
    update((d) => ({ ...d, edges: d.edges.map((e) => (e.key === key ? { ...e, include } : e)) }));

  const save = async () => {
    if (!check?.success) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(await api.saveConfig(check.data));
      setSaved(true);
      // El backend ya la usa: se vuelve a descubrir con ella.
      reloadProject();
    } catch {
      setError('No se pudo guardar la configuración.');
    } finally {
      setBusy(false);
    }
  };

  const exportFile = async (overwrite: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.exportConfig(overwrite);
      setExportState(result === 'exists' ? 'confirm' : 'written');
      if (result === 'written') reloadProject();
    } catch {
      setError('No se pudo escribir pulse.config.json en el proyecto.');
    } finally {
      setBusy(false);
    }
  };

  const included = draft?.services.filter((s) => s.include).length ?? 0;
  const edgesOn = draft?.edges.filter((e) => e.include && edgeAvailable(draft, e)).length ?? 0;

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <ScreenHeader>{name ?? 'Proyecto'}</ScreenHeader>
      <main className="flex-1 overflow-auto">
        <div className="mx-auto flex max-w-5xl flex-col gap-5 px-6 py-10">
          <div>
            <h2 className="text-xl font-bold text-ink">Configurar {name}</h2>
            <p className="mt-1 text-[13px] text-muted">
              Pulse ha mirado la carpeta y propone qué enseñar en el lienzo además de lo que corre
              en LocalStack. Marca lo que quieras y corrige lo que haga falta. Se guarda en Pulse:
              el proyecto no cambia salvo que lo exportes.
            </p>
            {analysis?.scanned.truncated && (
              <p className="mt-2 text-[12px] text-warn">
                El proyecto es grande y no se ha mirado entero ({analysis.scanned.files} ficheros):
                puede faltar algo.
              </p>
            )}
          </div>

          {status?.source === 'project' ? (
            <div className="rounded-lg border border-line bg-panel px-4 py-4 text-[13px] text-soft">
              Este proyecto ya tiene su propio <code className="font-mono">pulse.config.json</code>{' '}
              y Pulse usa ese. Para cambiarlo, edítalo en tu editor y pulsa Recargar.
              {status.issue && <p className="mt-2 text-err">{status.issue}</p>}
            </div>
          ) : draft === null ? (
            error ? null : (
              <p className="text-[13px] text-muted" role="status">
                Analizando la carpeta…
              </p>
            )
          ) : (
            <>
              <Card title="LocalStack" hint="Dónde corre LocalStack para este proyecto.">
                <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
                  <label className="flex flex-col gap-1 text-[12px] text-muted">
                    Endpoint
                    <input
                      value={draft.endpoint}
                      onChange={(e) => update((d) => ({ ...d, endpoint: e.target.value }))}
                      placeholder="El de la conexión elegida"
                      className={`${input} font-mono`}
                    />
                    <Proof evidence={draft.endpointEvidence} />
                  </label>
                  <label className="flex flex-col gap-1 text-[12px] text-muted">
                    Región
                    <input
                      value={draft.region}
                      onChange={(e) => update((d) => ({ ...d, region: e.target.value }))}
                      placeholder="us-east-1"
                      className={`${input} font-mono`}
                    />
                    <Proof evidence={draft.regionEvidence} />
                  </label>
                </div>
              </Card>

              <Card
                title={`Servicios (${included} de ${draft.services.length})`}
                hint="Tus servicios aparecen en el lienzo junto a los recursos. Con puerto y ruta de salud, Pulse comprueba si están arriba."
              >
                {draft.services.length === 0 ? (
                  <p className="text-[13px] text-muted">No se ha encontrado ningún servicio.</p>
                ) : (
                  <ul className="flex flex-col divide-y divide-line">
                    {draft.services.map((s) => (
                      <ServiceRow
                        key={s.id}
                        service={s}
                        onChange={(patch) => patchService(s.id, patch)}
                      />
                    ))}
                  </ul>
                )}
              </Card>

              <Card
                title={`Conexiones (${edgesOn} de ${draft.edges.length})`}
                hint="Las que no se ven en LocalStack: llamadas HTTP entre servicios y quién publica o consume."
              >
                {draft.edges.length === 0 ? (
                  <p className="text-[13px] text-muted">No se ha encontrado ninguna conexión.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {draft.edges.map((e) => {
                      const available = edgeAvailable(draft, e);
                      return (
                        <li key={e.key} className={available ? '' : 'opacity-50'}>
                          <label className="flex items-center gap-3 text-[13px]">
                            <input
                              type="checkbox"
                              checked={e.include && available}
                              disabled={!available}
                              onChange={(ev) => toggleEdge(e.key, ev.target.checked)}
                              className="h-4 w-4 accent-[var(--color-accent)]"
                            />
                            <span className="font-mono text-soft">{e.source}</span>
                            <span className="text-muted" aria-label="hacia">
                              →
                            </span>
                            <span className="font-mono text-soft">{e.target}</span>
                            <span className="rounded-full bg-surface px-2 py-px text-[11px] text-muted">
                              {VIA_LABEL[e.via]}
                            </span>
                          </label>
                          <div className="pl-7">
                            <Proof evidence={e.evidence} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </>
          )}
        </div>
      </main>

      <footer className="flex flex-wrap items-center gap-3 border-t border-line bg-panel px-6 py-3">
        <div className="min-w-0 flex-1 text-[13px]" aria-live="polite">
          {error ? (
            <span role="alert" className="text-err">
              {error}
            </span>
          ) : problem ? (
            <span className="text-warn">
              Revisa {problem.path.join('.')}: {problem.message}
            </span>
          ) : exportState === 'confirm' ? (
            <span className="text-warn">
              Ya hay un pulse.config.json en la carpeta. ¿Lo sustituyo por este?
            </span>
          ) : exportState === 'written' ? (
            <span className="text-ok">
              Escrito pulse.config.json en la raíz del proyecto. Ahora manda ese.
            </span>
          ) : saved ? (
            <span className="text-ok">Guardado en Pulse. El lienzo ya lo usa.</span>
          ) : null}
        </div>
        {status?.source === 'project' || exportState === 'written' ? (
          <button type="button" className={primary} onClick={close}>
            Ir al proyecto
          </button>
        ) : exportState === 'confirm' ? (
          <>
            <button type="button" className={button} onClick={() => setExportState('idle')}>
              Cancelar
            </button>
            <button
              type="button"
              className={primary}
              disabled={busy}
              onClick={() => void exportFile(true)}
            >
              Sustituir
            </button>
          </>
        ) : saved ? (
          <>
            <button
              type="button"
              className={button}
              disabled={busy}
              title="Escribe pulse.config.json en la raíz del proyecto, para versionarlo con él"
              onClick={() => void exportFile(false)}
            >
              Exportar a pulse.config.json
            </button>
            <button type="button" className={primary} onClick={close}>
              Ir al proyecto
            </button>
          </>
        ) : (
          <>
            <button type="button" className={button} onClick={close}>
              Ahora no
            </button>
            <button
              type="button"
              className={primary}
              disabled={busy || !check?.success}
              onClick={() => void save()}
            >
              Guardar en Pulse
            </button>
          </>
        )}
      </footer>
    </div>
  );
}
