// Acciones del detalle en vivo (ADR 0009): publicar, enviar, invocar, poner un evento o subir un
// objeto al recurso elegido, a través del backend. Solo se lanza al pulsar el botón; el resultado
// se ve aquí y en los contadores en vivo.
import type { ActionResult, GraphNode } from '@pulse/shared';
import { useId, useState, type FormEvent } from 'react';
import {
  buildAction,
  formFor,
  jsonHint,
  loadDraft,
  runActionApi,
  saveDraft,
  type FieldSpec,
  type FormSpec,
  type Values,
} from './actionForm.js';
import { buildStep } from './ownScenarios.js';
import { SaveToScenario } from './SaveToScenario.js';
import type { OwnScenariosState } from './useOwnScenarios.js';

const input =
  'w-full min-w-0 rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-[12px] text-ink placeholder:text-muted focus-visible:border-accent';
const primary =
  'min-h-9 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-semibold text-canvas transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50';
const output =
  'max-h-60 overflow-auto rounded-lg border border-line bg-canvas p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-soft';

type Feedback = { tone: 'ok' | 'err'; text: string; result?: ActionResult } | null;

export interface ResourceActionsProps {
  node: GraphNode;
  /** La arquitectura que se ve: dice si el nombre del recurso basta para reconocerlo. */
  nodes: readonly GraphNode[];
  /** Los escenarios del usuario; `null` si no hay dónde guardarlos (en el navegador). */
  own: OwnScenariosState | null;
  /** Hay un escenario lanzándose: cambiarlo a mitad lo confundiría. */
  locked: boolean;
}

export function ResourceActions({ node, ...rest }: ResourceActionsProps) {
  const spec = formFor(node);
  // Cada recurso tiene su formulario: al cambiar de recurso se rehace con lo último escrito.
  return spec ? <ActionForm key={node.id} node={node} spec={spec} {...rest} /> : null;
}

function ActionForm({ node, spec, nodes, own, locked }: ResourceActionsProps & { spec: FormSpec }) {
  const id = useId();
  const [values, setValues] = useState<Values>(() => loadDraft(node.id, spec));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const built = buildAction(spec, node.id, values);
    if (!built.ok) {
      setFeedback({ tone: 'err', text: built.message });
      return;
    }
    saveDraft(node.id, values);
    setBusy(true);
    setFeedback(null);
    const res = await runActionApi(built.request);
    setBusy(false);
    if (!res.ok) {
      setFeedback({ tone: 'err', text: res.message });
    } else if (res.value.failed) {
      setFeedback({ tone: 'err', text: 'La función ha fallado.', result: res.value });
    } else {
      setFeedback({ tone: 'ok', text: `${spec.done}: ${res.value.id}`, result: res.value });
    }
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-2.5 border-t border-line px-4 py-3.5"
    >
      <h3 id={`${id}-title`} className="text-[13px] font-semibold">
        {spec.title}
      </h3>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2.5" aria-busy={busy}>
        {spec.fields.map((field) => (
          <Field
            key={field.name}
            id={`${id}-${field.name}`}
            field={field}
            value={values[field.name] ?? ''}
            onChange={(value) => setValues((prev) => ({ ...prev, [field.name]: value }))}
          />
        ))}
        <div>
          <button type="submit" className={primary} disabled={busy}>
            {spec.verb}
          </button>
        </div>
      </form>
      <div role="status" aria-live="polite" className="flex flex-col gap-2 text-[13px]">
        {feedback && (
          <>
            <p className={`break-all ${feedback.tone === 'ok' ? 'text-ok' : 'text-err'}`}>
              {feedback.text}
            </p>
            {feedback.result?.output !== undefined && (
              <Output label="Respuesta" text={feedback.result.output} />
            )}
            {feedback.result?.logs !== undefined && (
              <Output label="Log" text={feedback.result.logs} />
            )}
          </>
        )}
      </div>
      <SaveToScenario step={buildStep(spec, node, values, nodes)} own={own} locked={locked} />
      <p className="text-[11px] text-muted">
        Llega a LocalStack de verdad: lo procesará quien esté suscrito o escuchando.
      </p>
    </section>
  );
}

function Field({
  id,
  field,
  value,
  onChange,
}: {
  id: string;
  field: FieldSpec;
  value: string;
  onChange: (value: string) => void;
}) {
  const hintId = field.json ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted">
        {field.label}
      </label>
      {field.multiline ? (
        <textarea
          id={id}
          rows={6}
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={hintId}
          className={`${input} resize-y leading-relaxed`}
        />
      ) : (
        <input
          id={id}
          required
          spellCheck={false}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={input}
        />
      )}
      {field.json && (
        <p id={hintId} className="text-xs text-muted">
          {jsonHint(value, field.json)}
        </p>
      )}
    </div>
  );
}

function Output({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted">{label}</p>
      <pre className={output}>{text}</pre>
    </div>
  );
}
