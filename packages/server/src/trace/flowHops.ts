// Los saltos de una ejecución, a partir de lo que se sabe de ella (ADR 0010). Se guarda por separado lo
// que dicen los mensajes y lo que dicen los logs de las Lambdas, y los saltos se calculan con todo a la
// vez: así el resultado no depende de qué llegó antes. Puro.
import type { Hop } from '@pulse/shared';

export interface FlowFacts {
  /** De los mensajes vistos en colas y espías, con lo que se deduce de ellos. */
  messages: Map<string, Hop>;
  /** De las invocaciones de Lambda leídas de sus logs. */
  logs: Map<string, Hop>;
}

export const emptyFacts = (): FlowFacts => ({ messages: new Map(), logs: new Map() });

const stepOf = (hop: Hop) => JSON.stringify([hop.from, hop.to, hop.status]);
const keyOf = (hop: Hop) => JSON.stringify([hop.from, hop.to, hop.status, hop.event ?? null]);

/**
 * Apunta unos saltos. El mismo paso con el mismo evento y resultado es uno solo (un reintento, otra
 * copia) y se queda el primero, salvo que fuera deducido y ahora se vea. Devuelve si hay algo nuevo.
 */
export function addFacts(facts: FlowFacts, from: keyof FlowFacts, hops: readonly Hop[]): boolean {
  let changed = false;
  for (const hop of hops) {
    const key = keyOf(hop);
    const old = facts[from].get(key);
    if (old && !(old.evidence === 'inferred' && hop.evidence === 'observed')) continue;
    // De una invocación solo estaba deducido el origen: sigue siendo la primera.
    facts[from].set(key, old && from === 'logs' ? { ...old, evidence: 'observed' } : hop);
    changed = true;
  }
  return changed;
}

/** Los saltos de la ejecución, en orden. */
export function flowHops({ messages, logs }: FlowFacts): Hop[] {
  const seen = [...messages.values()];
  /** Los eventos que se sabe que han pasado por un recurso; `undefined`, un mensaje sin tipo. */
  const eventsAt = (id: string) =>
    new Set(
      seen
        .filter((h) => h.from === id || (h.to === id && h.status !== 'error'))
        .map((h) => h.event),
    );

  /** Los eventos de los mensajes de toda la ejecución: un log que diga uno de estos habla de él. */
  const named = new Set(seen.flatMap((h) => h.event ?? []));

  const steps = new Map<string, { messages: Hop[]; logs: Hop[] }>();
  const step = (hop: Hop) => {
    const key = stepOf(hop);
    const found = steps.get(key) ?? { messages: [], logs: [] };
    steps.set(key, found);
    return found;
  };
  for (const hop of seen) step(hop).messages.push(hop);
  for (const hop of logs.values()) step(hop).logs.push(hop);
  const hops = [...steps.values()].flatMap((s) => joinStep(s.messages, s.logs, named, eventsAt));

  // El origen de una invocación se deduce del grafo; si el mensaje ya llegó a ese origen, está visto.
  const fromLogs = new Set([...logs.values()].map(stepOf));
  const reached = new Set(hops.filter((h) => h.evidence === 'observed').map((h) => h.to));
  const known = hops.map((hop): Hop => {
    if (hop.evidence !== 'inferred' || !reached.has(hop.from)) return hop;
    const invoked = fromLogs.has(stepOf(hop)) && !seen.includes(hop);
    return invoked ? { ...hop, evidence: 'observed' } : hop;
  });

  return known
    .map((hop) => (hop.status === 'dlq' ? afterAttempts(hop, known, eventsAt(hop.from)) : hop))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/**
 * Un mismo paso contado por los mensajes (que lo deducen) y por los logs (que lo ven). Lo que una
 * función escribe en `event` puede ser el evento del mensaje o el nombre de su línea de log
 * («order_processed»). Si alguno coincide con un mensaje, la función usa los nombres de los mensajes.
 */
function joinStep(
  messages: readonly Hop[],
  logs: readonly Hop[],
  named: ReadonlySet<string>,
  eventsAt: (id: string) => ReadonlySet<string | undefined>,
): Hop[] {
  const [message] = messages;
  const [log] = logs;
  if (!message || !log) return [...messages, ...logs];

  const names = new Set(messages.map((h) => h.event));
  if (logs.some((h) => names.has(h.event) || (h.event !== undefined && named.has(h.event)))) {
    const logged = new Set(logs.map((h) => h.event));
    return [
      ...messages.filter((h) => !logged.has(h.event)),
      // Un evento que solo conocen los logs también ha pasado; uno sin nombre ya está contado.
      ...logs.filter((h) => names.has(h.event) || h.event !== undefined),
    ];
  }
  // Nombres propios: con un solo evento, son sus invocaciones. Con varios no se sabe de cuál es cada una.
  if (eventsAt(message.from).size > 1) return [...messages];
  return [message.event === undefined ? log : { ...log, event: message.event }];
}

/**
 * El paso a la DLQ va después de lo que hizo el consumidor: su hora sale del envío original, anterior a
 * las invocaciones que fallaron. Lo que se sabe que es de otro evento no cuenta.
 */
function afterAttempts(
  hop: Hop,
  hops: readonly Hop[],
  events: ReadonlySet<string | undefined>,
): Hop {
  const attempts = hops.filter(
    (h) =>
      h.from === hop.from && h.status !== 'dlq' && (h.event === hop.event || !events.has(h.event)),
  );
  const latest = Math.max(Date.parse(hop.at), ...attempts.map((h) => Date.parse(h.at) + 1));
  return latest > Date.parse(hop.at) ? { ...hop, at: new Date(latest).toISOString() } : hop;
}
