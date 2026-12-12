// Mensajes de un recurso en el detalle del modo En vivo. Una cola enseña lo que tiene ahora,
// leído sin consumirlo. Un tópico, un bus o una Lambda no guardan mensajes: se enseña lo que ha
// pasado por ellos en las ejecuciones vistas.
import type { Execution, GraphNode } from '@pulse/shared';
import { useMemo } from 'react';
import { CopyButton } from '../inspector/CopyButton.js';
import { formatBody, recentMessages } from './recentMessages.js';
import { useQueueMessages } from './useQueueMessages.js';

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : timeFormat.format(t);
};

export function NodeMessages({
  node,
  executions,
  labelOf,
}: {
  node: GraphNode;
  executions: readonly Execution[];
  labelOf: (id: string) => string;
}) {
  return node.kind === 'queue' ? (
    <QueueMessageList node={node} labelOf={labelOf} />
  ) : (
    <RecentMessageList node={node} executions={executions} labelOf={labelOf} />
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2 border-t border-line px-4 py-3.5">
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <p className="text-[11px] text-muted">{hint}</p>
      {children}
    </section>
  );
}

function QueueMessageList({ node, labelOf }: { node: GraphNode; labelOf: (id: string) => string }) {
  const { data, error, loading } = useQueueMessages(node.id);
  const hidden = data ? data.total - data.messages.length : 0;
  return (
    <Section
      title="Mensajes en la cola"
      hint="Lo que hay ahora, leído sin consumirlo: la cola no nota nada. Se actualiza cada dos segundos."
    >
      {error && (
        <p role="alert" className="text-[12px] text-err">
          {error}
        </p>
      )}
      {loading && <p className="text-[13px] text-muted">Leyendo la cola…</p>}
      {data && data.messages.length === 0 && (
        <p className="text-[13px] text-muted">La cola está vacía.</p>
      )}
      {data && data.messages.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Mensajes">
          {data.messages.map((m) => (
            <MessageItem
              key={m.messageId}
              title={time(m.sentAt)}
              meta={[
                m.receiveCount > 0
                  ? `${m.receiveCount} ${m.receiveCount === 1 ? 'recepción' : 'recepciones'}`
                  : 'sin recibir',
                ...(m.deadLetterSource ? [`viene de ${labelOf(m.deadLetterSource)}`] : []),
              ]}
              id={m.messageId}
              body={formatBody(m.body)}
              truncated={m.truncated === true}
            />
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <p className="text-[11px] text-muted">
          Y {hidden} {hidden === 1 ? 'mensaje más' : 'mensajes más'}: se enseñan los{' '}
          {data?.messages.length} más recientes.
        </p>
      )}
    </Section>
  );
}

function RecentMessageList({
  node,
  executions,
  labelOf,
}: {
  node: GraphNode;
  executions: readonly Execution[];
  labelOf: (id: string) => string;
}) {
  const recent = useMemo(() => recentMessages(executions, node.id), [executions, node.id]);
  return (
    <Section
      title="Últimos mensajes"
      hint="Este recurso no guarda mensajes: son los que se han visto llegar a él en las ejecuciones."
    >
      {recent.length === 0 ? (
        <p className="text-[13px] text-muted">Aún no se ha visto llegar ningún mensaje.</p>
      ) : (
        <ul className="flex flex-col gap-1.5" aria-label="Mensajes">
          {recent.map((m) => (
            <MessageItem
              key={m.key}
              title={time(m.at)}
              meta={[
                `desde ${labelOf(m.from)}`,
                ...(m.status !== 'ok' ? [m.status === 'error' ? 'con error' : m.status] : []),
                ...(m.evidence === 'inferred' ? ['deducido'] : []),
              ]}
              id={m.correlationId ?? 'sin identificador'}
              body={formatBody(m.message)}
              truncated={false}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function MessageItem({
  title,
  meta,
  id,
  body,
  truncated,
}: {
  title: string;
  meta: readonly string[];
  id: string;
  body: string;
  truncated: boolean;
}) {
  return (
    <li>
      <details className="group rounded-md border border-line bg-surface/60 open:bg-surface">
        <summary className="flex cursor-pointer list-none flex-col gap-0.5 px-2.5 py-1.5 text-[12px] hover:bg-surface">
          <span className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-ink">{title}</span>
            <span className="min-w-0 truncate font-mono text-[11px] text-muted">{id}</span>
          </span>
          <span className="text-[11px] text-muted">{meta.join(' · ')}</span>
        </summary>
        <div className="relative border-t border-line">
          {body && <CopyButton text={body} />}
          <pre className="max-h-72 overflow-auto px-2.5 py-2 font-mono text-[11px] whitespace-pre-wrap break-all text-soft">
            {body || '(vacío)'}
          </pre>
        </div>
        {truncated && (
          <p className="px-2.5 pb-2 text-[11px] text-muted">Recortado: el original es más largo.</p>
        )}
      </details>
    </li>
  );
}
