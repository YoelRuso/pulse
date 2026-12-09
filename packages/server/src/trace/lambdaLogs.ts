// Logs de las Lambdas en CloudWatch Logs, convertidos en invocaciones completas (ADR 0010). Sirven
// para saber qué mensaje procesó cada invocación y si falló. Solo lee: nada se crea ni se borra.
// Lo que la función escribe puede ser privado, así que nada de ello va a ningún log de Pulse.
import {
  DescribeLogGroupsCommand,
  FilterLogEventsCommand,
  type CloudWatchLogsClient,
} from '@aws-sdk/client-cloudwatch-logs';
import { findCorrelationId, type CorrelationKeys } from './envelope.js';

export interface LogEvent {
  /** Grupo `/aws/lambda/<función>`. */
  group: string;
  stream: string;
  eventId: string;
  timestamp: number; // ms desde 1970
  message: string;
}

export interface LambdaInvocation {
  functionName: string;
  requestId: string;
  /** ISO 8601 con Z: la hora de START. */
  startedAt: string;
  durationMs?: number;
  failed: boolean;
  /** Primera línea de error, recortada a 500 caracteres. */
  error?: string;
  /** Lo que la función escribió en JSON: identificador de correlación y tipo de evento. */
  correlationId?: string;
  event?: string;
}

const GROUP_PREFIX = '/aws/lambda/';
const MAX_PAGES_PER_GROUP = 10;
/** Tope de páginas al listar grupos: evita un bucle si el servicio repite el token. */
const MAX_GROUP_PAGES = 20;
const MAX_ERROR_LENGTH = 500;

/** Dónde se quedó la lectura de cada grupo: no se repiten eventos ni se lee todo cada vez. */
export class LogCursor {
  readonly #lookbackMs: number;
  readonly #slackMs: number;
  /**
   * Por grupo, el timestamp más alto visto y los eventId de la ventana de relectura. Varios
   * streams escriben en un grupo y LocalStack vuelca cada invocación al terminar: un evento puede
   * llegar después que otro más reciente de otro stream.
   */
  readonly #seen = new Map<string, { latest: number; ids: Map<string, number> }>();

  constructor(options: { lookbackMs?: number; slackMs?: number } = {}) {
    this.#lookbackMs = options.lookbackMs ?? 5 * 60_000;
    this.#slackMs = options.slackMs ?? 30_000;
  }

  /** Desde cuándo pedir: un margen antes de lo último visto, para no perder lo que llega tarde. */
  startTime(group: string, now: number): number {
    const seen = this.#seen.get(group);
    return seen ? seen.latest - this.#slackMs : now - this.#lookbackMs;
  }

  /** Filtra los ya vistos (por eventId) y avanza. */
  accept(events: readonly LogEvent[]): LogEvent[] {
    const sorted = [...events].sort((a, b) => a.timestamp - b.timestamp);
    const fresh: LogEvent[] = [];
    for (const event of sorted) {
      let seen = this.#seen.get(event.group);
      if (!seen) {
        seen = { latest: event.timestamp, ids: new Map() };
        this.#seen.set(event.group, seen);
      }
      if (seen.ids.has(event.eventId)) continue;
      seen.ids.set(event.eventId, event.timestamp);
      seen.latest = Math.max(seen.latest, event.timestamp);
      fresh.push(event);
    }
    // Lo que queda fuera de la ventana ya no se vuelve a pedir: no hace falta recordarlo.
    for (const seen of this.#seen.values()) {
      for (const [id, ts] of seen.ids) if (ts < seen.latest - this.#slackMs) seen.ids.delete(id);
    }
    return fresh;
  }
}

const isNotFound = (error: unknown): boolean =>
  error instanceof Error && error.name === 'ResourceNotFoundException';

export async function collectLambdaLogs(
  logs: CloudWatchLogsClient,
  cursor: LogCursor,
  now: number = Date.now(),
): Promise<LogEvent[]> {
  const groups: string[] = [];
  let groupToken: string | undefined;
  for (let page = 0; page < MAX_GROUP_PAGES; page += 1) {
    const res = await logs.send(
      new DescribeLogGroupsCommand({
        logGroupNamePrefix: GROUP_PREFIX,
        ...(groupToken ? { nextToken: groupToken } : {}),
      }),
    );
    for (const g of res.logGroups ?? []) if (g.logGroupName) groups.push(g.logGroupName);
    groupToken = res.nextToken;
    if (!groupToken) break;
  }

  const events: LogEvent[] = [];
  for (const group of groups) {
    let token: string | undefined;
    try {
      for (let page = 0; page < MAX_PAGES_PER_GROUP; page += 1) {
        const res = await logs.send(
          new FilterLogEventsCommand({
            logGroupName: group,
            startTime: cursor.startTime(group, now),
            ...(token ? { nextToken: token } : {}),
          }),
        );
        for (const e of res.events ?? []) {
          if (
            e.eventId === undefined ||
            e.logStreamName === undefined ||
            e.timestamp === undefined ||
            e.message === undefined
          ) {
            continue;
          }
          events.push({
            group,
            stream: e.logStreamName,
            eventId: e.eventId,
            timestamp: e.timestamp,
            message: e.message,
          });
        }
        token = res.nextToken;
        if (!token) break;
      }
    } catch (error) {
      // El grupo se ha borrado entre listarlo y leerlo: no hay nada que ver.
      if (!isNotFound(error)) throw error;
    }
  }
  return cursor.accept(events);
}

// --- Lector ---------------------------------------------------------------------------------

const PLATFORM_LINE = /^(START|END|REPORT) RequestId: (\S+)/;
/** Línea de Node: `<fecha>\t<requestId>\t<NIVEL>\t<texto>`. */
const NODE_LINE = /^[^\t]*\t([^\t]+)\t(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\t([\s\S]*)$/;

interface Pending {
  group: string;
  stream: string;
  functionName: string;
  requestId: string;
  startedMs: number;
  durationMs?: number;
  error?: string;
  correlationId?: string;
  event?: string;
}

const firstLine = (text: string): string => (text.split(/[\r\n]/, 1)[0] ?? '').trim();

function tryJson(text: string): Record<string, unknown> | undefined {
  const t = text.trim();
  if (!t.startsWith('{')) return undefined;
  try {
    const v: unknown = JSON.parse(t);
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Junta los eventos de cada RequestId hasta su REPORT. Estado entre lecturas. */
export class LambdaLogReader {
  readonly #maxPendingMs: number;
  /** Invocaciones abiertas, por grupo + flujo + requestId. */
  readonly #pending = new Map<string, Pending>();
  /** La invocación abierta (START sin END) de cada flujo, para las líneas sin requestId. */
  readonly #openByStream = new Map<string, string>();

  /** Dónde dice el proyecto que está el identificador de correlación (ADR 0013). */
  readonly #correlationKeys: () => CorrelationKeys | undefined;

  constructor(
    options: { maxPendingMs?: number; correlationKeys?: () => CorrelationKeys | undefined } = {},
  ) {
    this.#maxPendingMs = options.maxPendingMs ?? 60_000;
    this.#correlationKeys = options.correlationKeys ?? (() => undefined);
  }

  /** Devuelve solo las invocaciones que se completan en esta lectura. */
  read(events: readonly LogEvent[], now: number = Date.now()): LambdaInvocation[] {
    const done: LambdaInvocation[] = [];
    const ordered = [...events].sort((a, b) => a.timestamp - b.timestamp);

    for (const e of ordered) {
      const streamKey = `${e.group}\u0000${e.stream}`;
      const platform = PLATFORM_LINE.exec(e.message);
      const node = platform ? null : NODE_LINE.exec(e.message);
      const requestId = platform?.[2] ?? node?.[1] ?? this.#openByStream.get(streamKey);
      // Sin START visto ni invocación abierta no hay a quién atribuir la línea.
      if (requestId === undefined) continue;

      const key = `${streamKey}\u0000${requestId}`;
      let inv = this.#pending.get(key);
      // Un END o REPORT sin nada previo es de una invocación ya descartada: no se resucita.
      if (inv === undefined && platform && platform[1] !== 'START') continue;
      if (inv === undefined) {
        inv = {
          group: e.group,
          stream: e.stream,
          functionName: e.group.startsWith(GROUP_PREFIX)
            ? e.group.slice(GROUP_PREFIX.length)
            : e.group,
          requestId,
          startedMs: e.timestamp,
        };
        this.#pending.set(key, inv);
      }

      if (platform) {
        const kind = platform[1];
        if (kind === 'START') {
          inv.startedMs = e.timestamp;
          this.#openByStream.set(streamKey, requestId);
        } else if (kind === 'END') {
          if (this.#openByStream.get(streamKey) === requestId) this.#openByStream.delete(streamKey);
        } else {
          const m = /Duration: ([\d.]+) ms/.exec(e.message.replace(/Billed Duration:[^\t]*/, ''));
          if (m?.[1] !== undefined) inv.durationMs = Number(m[1]);
          // Un timeout lo cuenta el REPORT de LocalStack con `Status: timeout`.
          if (inv.error === undefined && /Status: timeout/.test(e.message)) {
            inv.error = 'Task timed out';
          }
          if (this.#openByStream.get(streamKey) === requestId) this.#openByStream.delete(streamKey);
          this.#pending.delete(key);
          done.push(this.#finish(inv));
        }
        continue;
      }

      // Línea de la aplicación: en Node el texto va tras el nivel.
      const level = node?.[2];
      const text = node ? (node[3] ?? '') : e.message;
      if (inv.error === undefined) {
        if (
          level === 'ERROR' ||
          /^\[ERROR\]/.test(text) ||
          /Task timed out/.test(text) ||
          /Traceback/.test(text)
        ) {
          inv.error = firstLine(text).slice(0, MAX_ERROR_LENGTH);
        }
      }
      const json = tryJson(text);
      if (json !== undefined) {
        const corr = findCorrelationId(json, this.#correlationKeys());
        if (inv.correlationId === undefined && corr !== undefined) inv.correlationId = corr;
        if (inv.event === undefined) {
          const ev = json['event'] ?? json['type'];
          if (typeof ev === 'string' && ev.length > 0) inv.event = ev;
        }
      }
    }

    // Una invocación que lleva demasiado sin REPORT se da por perdida (el log se cortó).
    for (const [key, inv] of this.#pending) {
      if (now - inv.startedMs <= this.#maxPendingMs) continue;
      this.#pending.delete(key);
      const streamKey = `${inv.group}\u0000${inv.stream}`;
      if (this.#openByStream.get(streamKey) === inv.requestId) this.#openByStream.delete(streamKey);
    }
    return done;
  }

  #finish(inv: Pending): LambdaInvocation {
    return {
      functionName: inv.functionName,
      requestId: inv.requestId,
      startedAt: new Date(inv.startedMs).toISOString(),
      ...(inv.durationMs !== undefined ? { durationMs: inv.durationMs } : {}),
      failed: inv.error !== undefined,
      ...(inv.error !== undefined ? { error: inv.error } : {}),
      ...(inv.correlationId !== undefined ? { correlationId: inv.correlationId } : {}),
      ...(inv.event !== undefined ? { event: inv.event } : {}),
    };
  }
}
