// Cambiar un escenario del usuario (ADR 0020): el nombre, el orden de los pasos, quitar alguno o
// borrarlo entero. Cada cambio se guarda al hacerlo.
import type { SavedScenario } from '@pulse/shared';
import { useId, useState, type FormEvent } from 'react';
import { CopyButton } from '../inspector/CopyButton.js';
import { scenarioEdits, type Edit } from './ownScenarios.js';
import { ACTION_TEXT } from './scenarioRun.js';
import type { SaveEdit } from './useOwnScenarios.js';

const button =
  'min-h-8 rounded-md border border-line px-2.5 py-1 text-[12px] font-semibold text-soft transition-colors hover:border-soft/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50';
const icon =
  'grid h-7 w-7 shrink-0 place-items-center rounded-md text-[13px] text-muted hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-40';

export function ScenarioEditor({
  scenario,
  disabled,
  save,
  onRenamed,
  onClose,
}: {
  scenario: SavedScenario;
  /** Se está guardando, o hay un escenario en marcha. */
  disabled: boolean;
  save: SaveEdit;
  onRenamed: (name: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(scenario.name);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply(edit: (list: readonly SavedScenario[]) => Edit) {
    const result = await save(edit);
    setError(result.ok ? null : result.message);
    return result.ok;
  }

  async function remove() {
    // Cerrar el editor: si no, otro que se cree con este nombre se abriría editándose.
    if (await apply((list) => scenarioEdits.remove(list, scenario.name))) onClose();
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (await apply((list) => scenarioEdits.rename(list, scenario.name, name))) {
      onRenamed(name.trim());
    }
  }

  return (
    <li
      aria-label={`Editar ${scenario.name}`}
      className="flex flex-col gap-2 rounded-md border border-accent/60 px-2.5 py-2"
    >
      <form onSubmit={(e) => void rename(e)} className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor={id} className="text-xs text-muted">
            Nombre
          </label>
          <input
            id={id}
            required
            maxLength={80}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full min-w-0 rounded-md border border-line bg-canvas px-2 py-1 text-[13px] text-ink focus-visible:border-accent"
          />
        </div>
        <button
          type="submit"
          className={button}
          disabled={disabled || name.trim() === scenario.name}
        >
          Renombrar
        </button>
      </form>
      <ol className="flex flex-col text-[12px] text-soft" aria-label="Pasos">
        {scenario.steps.map((step, index) => (
          <li key={index} className="flex items-center gap-0.5">
            <span className="min-w-0 flex-1 break-words">
              {ACTION_TEXT[step.action]} <span className="font-mono text-ink">{step.target}</span>
            </span>
            <button
              type="button"
              className={icon}
              aria-label={`Subir el paso ${index + 1}`}
              disabled={disabled || index === 0}
              onClick={() =>
                void apply((list) => scenarioEdits.moveStep(list, scenario.name, index, -1))
              }
            >
              ↑
            </button>
            <button
              type="button"
              className={icon}
              aria-label={`Bajar el paso ${index + 1}`}
              disabled={disabled || index === scenario.steps.length - 1}
              onClick={() =>
                void apply((list) => scenarioEdits.moveStep(list, scenario.name, index, 1))
              }
            >
              ↓
            </button>
            <button
              type="button"
              className={icon}
              aria-label={`Quitar el paso ${index + 1}`}
              disabled={disabled || scenario.steps.length === 1}
              onClick={() =>
                void apply((list) => scenarioEdits.removeStep(list, scenario.name, index))
              }
            >
              ✕
            </button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={onClose}>
          Listo
        </button>
        <CopyButton
          className={button}
          label="Copiar JSON"
          text={JSON.stringify(scenario, null, 2)}
        />
      </div>
      {/* En su propia línea: la pregunta es más ancha, y si saltara de sitio se perdería el clic. */}
      <div>
        <button
          type="button"
          className={`${button} ${confirming ? 'border-err/60 text-err' : ''}`}
          disabled={disabled}
          onBlur={() => setConfirming(false)}
          onClick={(e) => {
            // El segundo clic de un doble clic no confirma: aún no se ha leído la pregunta.
            if (e.detail > 1) return;
            if (!confirming) setConfirming(true);
            else void remove();
          }}
        >
          {confirming ? '¿Borrar del todo?' : 'Borrar'}
        </button>
      </div>
      {error !== null && (
        <p role="alert" className="text-[12px] text-err">
          {error}
        </p>
      )}
    </li>
  );
}
