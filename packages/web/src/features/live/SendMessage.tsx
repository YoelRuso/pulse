// Sección «Enviar mensaje» del detalle en vivo (ADR 0009): publica en el tópico o envía a la cola
// elegida a través del backend. Solo se envía al pulsar el botón; el resultado se ve en los
// contadores en vivo.
import { isFifo, type GraphNode } from '@pulse/shared';
import { useId, useState, type FormEvent } from 'react';
import { actionFor, bodyKind, buildRequest, loadDraft, saveDraft, sendApi } from './sendDraft.js';

const input =
  'w-full min-w-0 rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-[12px] text-ink placeholder:text-muted focus-visible:border-accent';
const primary =
  'min-h-9 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-semibold text-canvas transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50';

type Feedback = { tone: 'ok' | 'err'; text: string } | null;

const BODY_HINT = {
  empty: 'Escribe el mensaje.',
  json: 'JSON válido.',
  text: 'No es JSON: se enviará tal cual, como texto.',
} as const;

export function SendMessage({ node }: { node: GraphNode }) {
  const action = actionFor(node.kind);
  // Cada recurso tiene su formulario: al cambiar de recurso se rehace con su último mensaje.
  return action ? <SendForm key={node.id} node={node} action={action} /> : null;
}

function SendForm({
  node,
  action,
}: {
  node: GraphNode;
  action: NonNullable<ReturnType<typeof actionFor>>;
}) {
  const id = useId();
  const [body, setBody] = useState(() => loadDraft(node.id));
  const [groupId, setGroupId] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const fifo = isFifo(node.id);
  const verb = action === 'sns-publish' ? 'Publicar' : 'Enviar';

  async function submit(e: FormEvent) {
    e.preventDefault();
    const built = buildRequest(action, node.id, body, groupId);
    if (!built.ok) {
      setFeedback({ tone: 'err', text: built.message });
      return;
    }
    saveDraft(node.id, body);
    setBusy(true);
    setFeedback(null);
    const res = await sendApi(built.request);
    setBusy(false);
    setFeedback(
      res.ok
        ? {
            tone: 'ok',
            text: `${verb === 'Publicar' ? 'Publicado' : 'Enviado'}: ${res.value.messageId}`,
          }
        : { tone: 'err', text: res.message },
    );
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-2.5 border-t border-line px-4 py-3.5"
    >
      <h3 id={`${id}-title`} className="text-[13px] font-semibold">
        {action === 'sns-publish' ? 'Publicar un mensaje' : 'Enviar un mensaje'}
      </h3>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2.5" aria-busy={busy}>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-body`} className="text-xs text-muted">
            Mensaje
          </label>
          <textarea
            id={`${id}-body`}
            rows={7}
            spellCheck={false}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            aria-describedby={`${id}-body-hint`}
            className={`${input} resize-y leading-relaxed`}
          />
          <p id={`${id}-body-hint`} className="text-xs text-muted">
            {BODY_HINT[bodyKind(body)]}
          </p>
        </div>
        {fifo && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-group`} className="text-xs text-muted">
              Grupo de mensajes (FIFO)
            </label>
            <input
              id={`${id}-group`}
              required
              spellCheck={false}
              autoComplete="off"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              className={input}
            />
          </div>
        )}
        <div>
          <button type="submit" className={primary} disabled={busy}>
            {verb}
          </button>
        </div>
      </form>
      <div role="status" aria-live="polite" className="text-[13px] break-all">
        {feedback && (
          <p className={feedback.tone === 'ok' ? 'text-ok' : 'text-err'}>{feedback.text}</p>
        )}
      </div>
      <p className="text-[11px] text-muted">
        Llega a LocalStack de verdad: lo procesará quien esté suscrito o escuchando.
      </p>
    </section>
  );
}
