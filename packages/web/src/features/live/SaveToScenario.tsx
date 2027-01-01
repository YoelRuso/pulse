// «Guardar en un escenario…», debajo del formulario de una acción (ADR 0020): lo escrito pasa a ser el
// paso de un escenario nuevo o de uno que ya existe. En el navegador no hay dónde guardarlo y se copia.
import { useId, useState, type FormEvent } from 'react';
import { CopyButton } from '../inspector/CopyButton.js';
import { scenarioEdits, type BuiltStep } from './ownScenarios.js';
import type { OwnScenariosState } from './useOwnScenarios.js';

const secondary =
  'min-h-8 rounded-md border border-line px-2.5 py-1 text-[12px] font-semibold text-soft transition-colors hover:border-soft/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50';
const field =
  'w-full min-w-0 rounded-md border border-line bg-canvas px-2.5 py-1.5 text-[13px] text-ink focus-visible:border-accent';

/** Un nombre de escenario no puede estar vacío: no choca con ninguno. */
const NEW = '';

export function SaveToScenario({
  step,
  own,
  locked,
}: {
  step: BuiltStep;
  own: OwnScenariosState | null;
  locked: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(NEW);
  const [name, setName] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  if (!own) {
    return step.ok ? (
      <div>
        <CopyButton
          className={secondary}
          label="Copiar como paso de un escenario"
          text={JSON.stringify(step.step, null, 2)}
        />
      </div>
    ) : null;
  }

  // El elegido puede haberse borrado desde el otro panel.
  const chosen = own.list.some((s) => s.name === target) ? target : NEW;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!own) return;
    if (!step.ok) return setFeedback({ ok: false, text: step.message });
    const { step: action } = step;
    const result = await own.save((list) =>
      chosen === NEW
        ? scenarioEdits.create(list, name, action)
        : scenarioEdits.append(list, chosen, action),
    );
    if (!result.ok) return setFeedback({ ok: false, text: result.message });
    const saved = chosen === NEW ? name.trim() : chosen;
    setFeedback({ ok: true, text: `Guardado en «${saved}». Está en la vista Escenarios.` });
    setTarget(saved);
    setName('');
    setOpen(false);
  }

  return (
    <div className="flex flex-col gap-2">
      <div>
        <button
          type="button"
          className={secondary}
          aria-expanded={open}
          aria-controls={`${id}-form`}
          onClick={() => {
            setOpen(!open);
            setFeedback(null);
          }}
        >
          Guardar en un escenario…
        </button>
      </div>
      <form
        id={`${id}-form`}
        hidden={!open}
        onSubmit={(e) => void submit(e)}
        aria-label="Guardar en un escenario"
        className="flex flex-col gap-2 rounded-lg border border-line p-2.5 [&[hidden]]:hidden"
      >
        {own.error && <p className="text-[12px] text-err">{own.error}</p>}
        {own.list.length > 0 && (
          <label className="flex flex-col gap-1 text-xs text-muted">
            Escenario
            <select className={field} value={chosen} onChange={(e) => setTarget(e.target.value)}>
              <option value={NEW}>Uno nuevo</option>
              {own.list.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {chosen === NEW && (
          <label className="flex flex-col gap-1 text-xs text-muted">
            Nombre
            <input
              className={field}
              required
              maxLength={80}
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <p className="text-[11px] text-muted">
          Al lanzarlo se rellenan <code>{'{{runId}}'}</code> (el mismo en todos los pasos),{' '}
          <code>{'{{uuid}}'}</code> y <code>{'{{now}}'}</code>.
        </p>
        {locked && (
          <p className="text-[11px] text-muted">Hay un escenario en marcha: espera a que acabe.</p>
        )}
        <div>
          <button
            type="submit"
            className={secondary}
            disabled={locked || own.saving || own.error !== null}
          >
            {chosen === NEW ? 'Crear escenario' : 'Añadir paso'}
          </button>
        </div>
      </form>
      <p
        role="status"
        className={`text-[12px] empty:-mt-2 ${feedback?.ok ? 'text-ok' : 'text-err'}`}
      >
        {feedback?.text}
      </p>
    </div>
  );
}
