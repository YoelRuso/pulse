// Panel Conexión: a qué LocalStack mira Pulse. Se puede probar un endpoint antes de usarlo y
// buscar LocalStack en los puertos habituales. El backend vuelve a comprobar que sea local.
import type { Connection, LocalStackHealth, ProjectSummary } from '@pulse/shared';
import { useId, useState, type FormEvent } from 'react';
import { connectionApi, sameConnection, type ApiResult } from './connectionClient.js';

const input =
  'w-full min-w-0 rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-[13px] text-ink placeholder:text-muted focus-visible:border-accent';
const secondary =
  'min-h-9 rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink transition-colors hover:border-soft/50 disabled:cursor-not-allowed disabled:opacity-50';
const primary =
  'min-h-9 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-semibold text-canvas transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50';

type Feedback = { tone: 'ok' | 'err'; text: string } | null;

function describe(health: LocalStackHealth): Feedback {
  if (!health.reachable) return { tone: 'err', text: `No responde en ${health.endpoint}.` };
  const version = health.version ? ` ${health.version}` : '';
  const services = health.services.length ? health.services.join(', ') : 'ninguno';
  return {
    tone: 'ok',
    text: `LocalStack${version} responde. Servicios activos: ${services}.`,
  };
}

export function ConnectionPanel({
  connection,
  project = null,
  onApply,
}: {
  /** La conexión activa, o `null` si no hay backend. */
  connection: Connection | null;
  /** El proyecto observado: si su `pulse.config.json` pide esta conexión, se dice (ADR 0013). */
  project?: ProjectSummary | null;
  onApply: (connection: Connection) => Promise<ApiResult<Connection>>;
}) {
  const id = useId();
  const [endpoint, setEndpoint] = useState(connection?.endpoint ?? 'http://localhost:4566');
  const [region, setRegion] = useState(connection?.region ?? 'us-east-1');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [found, setFound] = useState<LocalStackHealth[] | null>(null);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } finally {
      setBusy(false);
    }
  };

  const test = () =>
    run(async () => {
      const result = await connectionApi.test(endpoint);
      setFeedback(result.ok ? describe(result.value) : { tone: 'err', text: result.message });
    });

  const detect = () =>
    run(async () => {
      const result = await connectionApi.detect();
      if (result.ok) setFound(result.value);
      else setFeedback({ tone: 'err', text: result.message });
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const result = await onApply({ endpoint, region });
      setFeedback(
        result.ok
          ? { tone: 'ok', text: `Conectado a ${result.value.endpoint} (${result.value.region}).` }
          : { tone: 'err', text: result.message },
      );
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-4 p-3 text-[13px]">
      <p className="text-muted">
        {connection ? (
          <>
            Mirando <span className="font-mono break-all text-ink">{connection.endpoint}</span> en{' '}
            <span className="font-mono text-ink">{connection.region}</span>.
            {project?.connection && sameConnection(project.connection, connection) && (
              <> La pide el proyecto en su pulse.config.json.</>
            )}
          </>
        ) : (
          'Sin conexión con el backend de Pulse.'
        )}
      </p>

      <form onSubmit={submit} className="flex flex-col gap-3" aria-busy={busy}>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-endpoint`} className="font-semibold">
            Endpoint
          </label>
          <input
            id={`${id}-endpoint`}
            type="url"
            required
            spellCheck={false}
            autoComplete="off"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            aria-describedby={`${id}-endpoint-hint`}
            className={input}
          />
          <p id={`${id}-endpoint-hint`} className="text-xs text-muted">
            Solo LocalStack local: localhost, 127.0.0.1 o localstack.
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-region`} className="font-semibold">
            Región
          </label>
          <input
            id={`${id}-region`}
            required
            spellCheck={false}
            autoComplete="off"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className={input}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primary} disabled={busy}>
            Conectar
          </button>
          <button type="button" className={secondary} disabled={busy} onClick={() => void test()}>
            Probar
          </button>
        </div>
      </form>

      <div role="status" aria-live="polite">
        {feedback && (
          <p className={feedback.tone === 'ok' ? 'text-ok' : 'text-err'}>{feedback.text}</p>
        )}
      </div>

      <section aria-labelledby={`${id}-detect`} className="flex flex-col gap-2">
        <h3 id={`${id}-detect`} className="font-semibold">
          Buscar LocalStack
        </h3>
        <p className="text-xs text-muted">Prueba los puertos 4566 a 4570 de este equipo.</p>
        <button
          type="button"
          className={`${secondary} self-start`}
          disabled={busy}
          onClick={() => void detect()}
        >
          Buscar
        </button>
        {found && found.length === 0 && (
          <p className="text-muted">No se ha encontrado ninguno en esos puertos.</p>
        )}
        {found && found.length > 0 && (
          <ul className="flex flex-col gap-1">
            {found.map((h) => (
              <li key={h.endpoint}>
                <button
                  type="button"
                  onClick={() => {
                    setEndpoint(h.endpoint);
                    setFeedback(describe(h));
                  }}
                  className="flex w-full min-w-0 flex-col rounded-md border border-line px-2.5 py-1.5 text-left hover:border-soft/50"
                >
                  <span className="font-mono break-all">{h.endpoint}</span>
                  {h.version && <span className="text-xs text-muted">LocalStack {h.version}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
