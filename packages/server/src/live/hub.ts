// Vigilante del modo En vivo (ADR 0008). Mientras haya alguna ventana escuchando pregunta a
// LocalStack cada poco y reparte lo que cambia: contadores de las colas, la arquitectura, si
// LocalStack responde y, con el recorrido en vivo (ADR 0010), las ejecuciones que se observan.
// Sin nadie escuchando no hace ninguna petición.
import type {
  Connection,
  Graph,
  LiveEvent,
  QueueStats,
  ServiceHealth,
  Topology,
} from '@pulse/shared';
import { isNetworkError, LocalStackUnreachableError } from '../discovery/discover.js';
import type { CorrelationKeys } from '../trace/envelope.js';
import type { LambdaInvocation } from '../trace/lambdaLogs.js';
import type { SpiedMessage } from '../spies/manager.js';
import type { PeekedMessage } from '../trace/peek.js';
import { Tracer } from '../trace/tracer.js';

export interface LiveSources {
  queueStats: (connection: Connection) => Promise<Record<string, QueueStats>>;
  topology: (connection: Connection) => Promise<Topology>;
  /** Mensajes de cada cola, leídos sin consumirlos. Sin esta fuente no hay recorrido en vivo. */
  peek?: (connection: Connection) => Promise<PeekedMessage[]>;
  /** Invocaciones de Lambda que se completan desde la lectura anterior, leídas de sus logs. */
  invocations?: (connection: Connection) => Promise<LambdaInvocation[]>;
  /** Lo que ha llegado a las colas espía, o `null` si están apagadas (sin tocar LocalStack). */
  spied?: (connection: Connection, graph: Graph) => Promise<SpiedMessage[] | null>;
  /**
   * Salud de los servicios propios de `pulse.config.json` (ADR 0013), por id de nodo. No es de
   * LocalStack: no dice nada de si responde. Nunca falla; vacío si no hay ninguno.
   */
  services?: () => Promise<Record<string, ServiceHealth>>;
}

export interface LiveHubOptions {
  /** Cada cuánto se leen los contadores. */
  statsMs?: number;
  /** Cada cuánto se vuelve a descubrir la arquitectura. */
  topologyMs?: number;
  /** Cada cuánto se miran los mensajes de las colas. */
  traceMs?: number;
  /** Cada cuánto se pregunta por la salud de los servicios propios. */
  servicesMs?: number;
  /** Ejecuciones que se recuerdan para quien llega tarde. */
  traceLimit?: number;
  /** Fallos que no son de red (un servicio que LocalStack no tiene activo, un fallo de Pulse). */
  onError?: (error: unknown) => void;
  now?: () => Date;
  /** Dónde dice el proyecto que está el identificador de correlación (ADR 0013). */
  correlationKeys?: () => CorrelationKeys | undefined;
}

/** Ejecuciones que recibe de golpe quien se suscribe: las más recientes. */
const LATE_TRACES = 50;

type Kind = 'health' | 'topology' | 'stats' | 'services';
type Reading = 'topology' | 'stats' | 'trace' | 'logs' | 'spies' | 'services';
type Listener = (event: LiveEvent) => void;

const unreachable = (error: unknown) =>
  error instanceof LocalStackUnreachableError || isNetworkError(error);

export class LiveHub {
  private readonly listeners = new Set<Listener>();
  private readonly statsMs: number;
  private readonly topologyMs: number;
  private readonly traceMs: number;
  private readonly servicesMs: number;
  private readonly tracer: Tracer;
  /** El grafo más reciente: el correlador lo necesita para explicar cada mensaje. */
  private graph: Graph | null = null;
  private readonly onError: (error: unknown) => void;
  private readonly now: () => Date;
  private timers: ReturnType<typeof setInterval>[] = [];
  /** Lo último de cada tipo, para que una ventana que llega tarde lo vea al momento. */
  private last: Partial<Record<Kind, LiveEvent>> = {};
  private keys: Partial<Record<'topology' | 'stats' | 'services', string>> = {};
  /** Si alguna vez se envió salud de servicios: tras un `reset` a un proyecto sin ellos, hay que vaciarlos. */
  private hadServices = false;
  private reachable: boolean | null = null;
  /** Cambia con cada conexión: lo que responda la anterior ya no vale. */
  private generation = 0;
  /** Lectura en curso de cada tipo y de qué generación, para no solaparlas. */
  private busy: Partial<Record<Reading, number>> = {};
  /**
   * El último fallo avisado de cada lectura. Va por separado: que los contadores respondan no
   * arregla los logs, y si compartieran el registro el mismo fallo se avisaría en cada vuelta.
   */
  private lastError: Partial<Record<Reading, string>> = {};

  constructor(
    private readonly sources: LiveSources,
    private readonly connection: () => Connection,
    options: LiveHubOptions = {},
  ) {
    this.statsMs = options.statsMs ?? 2000;
    this.topologyMs = options.topologyMs ?? 15_000;
    this.traceMs = options.traceMs ?? 1000;
    this.servicesMs = options.servicesMs ?? 5000;
    this.tracer = new Tracer({
      limit: options.traceLimit ?? 200,
      ...(options.correlationKeys ? { correlationKeys: options.correlationKeys } : {}),
    });
    this.onError = options.onError ?? (() => undefined);
    this.now = options.now ?? (() => new Date());
  }

  /** El último grafo descubierto, si lo hay. */
  get currentGraph(): Graph | null {
    return this.graph;
  }

  get listening(): number {
    return this.listeners.size;
  }

  /** Empieza a recibir eventos. Devuelve la función para dejar de hacerlo. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    for (const event of Object.values(this.last)) listener(event);
    // Las ejecuciones recientes, para que quien llega tarde vea qué ha pasado.
    for (const execution of this.tracer.list().slice(-LATE_TRACES)) {
      listener({ type: 'trace', execution });
    }
    if (this.listeners.size === 1) this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.stop();
    };
  }

  /** La conexión ha cambiado: se olvida lo anterior y se pregunta al nuevo LocalStack ya. */
  reset(): void {
    this.generation += 1;
    this.last = {};
    this.keys = {};
    this.reachable = null;
    this.busy = {};
    this.lastError = {};
    this.graph = null;
    this.tracer.clear();
    if (this.timers.length > 0) {
      this.stop();
      this.start();
    }
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  private start(): void {
    void this.readTopology();
    void this.readStats();
    this.timers = [
      setInterval(() => void this.readStats(), this.statsMs),
      setInterval(() => void this.readTopology(), this.topologyMs),
    ];
    if (this.sources.peek) {
      this.timers.push(setInterval(() => void this.readTrace(), this.traceMs));
    }
    if (this.sources.invocations) {
      this.timers.push(setInterval(() => void this.readLogs(), this.traceMs));
    }
    if (this.sources.spied) {
      this.timers.push(setInterval(() => void this.readSpies(), this.traceMs));
    }
    if (this.sources.services) {
      void this.readServices();
      this.timers.push(setInterval(() => void this.readServices(), this.servicesMs));
    }
  }

  private emit(kind: Kind | null, event: LiveEvent): void {
    if (kind) this.last[kind] = event;
    for (const listener of this.listeners) listener(event);
  }

  private setReachable(reachable: boolean, endpoint: string): void {
    if (reachable === this.reachable) return;
    const recovered = this.reachable === false && reachable;
    this.reachable = reachable;
    if (!reachable) {
      // Lo que se sabía de este LocalStack ya no es cierto: al volver se envía todo de nuevo.
      this.keys = {};
      delete this.last.stats;
      delete this.last.topology;
    }
    this.emit('health', { type: 'health', reachable, endpoint });
    if (recovered) void this.readTopology();
  }

  private report(kind: Reading, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    // Un servicio que falla falla en cada lectura: se cuenta una vez, no cada segundo.
    if (message === this.lastError[kind]) return;
    this.lastError[kind] = message;
    this.onError(error);
  }

  private async read<T>(
    kind: Reading,
    fetchData: (connection: Connection) => Promise<T | null>,
    onData: (data: T) => void,
  ): Promise<void> {
    const generation = this.generation;
    if (this.busy[kind] === generation) return;
    this.busy[kind] = generation;
    const connection = this.connection();
    try {
      const data = await fetchData(connection);
      // `null` indica que la fuente no consultó LocalStack (p. ej. espías apagadas): no cambia salud.
      if (generation !== this.generation || data === null) return;
      this.setReachable(true, connection.endpoint);
      delete this.lastError[kind];
      onData(data);
    } catch (error) {
      if (generation !== this.generation) return;
      if (unreachable(error)) this.setReachable(false, connection.endpoint);
      else this.report(kind, error);
    } finally {
      if (this.busy[kind] === generation) delete this.busy[kind];
    }
  }

  /** Envía el evento solo si ha cambiado algo desde el anterior de su tipo. */
  private emitChanged(
    kind: 'topology' | 'stats' | 'services',
    key: string,
    event: LiveEvent,
  ): void {
    if (key === this.keys[kind]) return;
    this.keys[kind] = key;
    this.emit(kind, event);
  }

  private readStats(): Promise<void> {
    return this.read('stats', this.sources.queueStats, (queues) =>
      this.emitChanged('stats', JSON.stringify(queues), {
        type: 'stats',
        at: this.now().toISOString(),
        queues,
      }),
    );
  }

  private readTopology(): Promise<void> {
    return this.read('topology', this.sources.topology, (topology) => {
      this.graph = topology.graph;
      // La hora del descubrimiento cambia siempre: solo cuenta lo que se ha descubierto.
      this.emitChanged('topology', JSON.stringify([topology.graph, topology.issues]), {
        type: 'topology',
        topology,
      });
    });
  }

  private readTrace(): Promise<void> {
    const peek = this.sources.peek;
    // Sin grafo no hay con qué explicar los mensajes: se espera al primer descubrimiento.
    if (!peek || !this.graph) return Promise.resolve();
    return this.read('trace', peek, (messages) => {
      if (!this.graph) return;
      for (const execution of this.tracer.ingest(messages, this.graph)) {
        this.emit(null, { type: 'trace', execution });
      }
    });
  }

  private readLogs(): Promise<void> {
    const invocations = this.sources.invocations;
    if (!invocations || !this.graph) return Promise.resolve();
    return this.read('logs', invocations, (found) => {
      if (!this.graph) return;
      for (const execution of this.tracer.ingestInvocations(found, this.graph)) {
        this.emit(null, { type: 'trace', execution });
      }
    });
  }

  /**
   * Va aparte de `read`: un servicio propio que responde no dice que LocalStack responda, ni uno
   * caído que no lo haga.
   */
  private async readServices(): Promise<void> {
    const services = this.sources.services;
    const generation = this.generation;
    if (!services || this.busy.services === generation) return;
    this.busy.services = generation;
    try {
      const found = await services();
      if (generation !== this.generation) return;
      // Sin servicios propios no se envía nada, salvo que antes sí hubiera y haya que limpiarlos.
      const empty = Object.keys(found).length === 0;
      if (empty && !this.hadServices && this.keys.services === undefined) return;
      this.hadServices = !empty;
      this.emitChanged('services', JSON.stringify(found), {
        type: 'services',
        at: this.now().toISOString(),
        services: found,
      });
    } catch (error) {
      if (generation === this.generation) this.report('services', error);
    } finally {
      if (this.busy.services === generation) delete this.busy.services;
    }
  }

  private readSpies(): Promise<void> {
    const spied = this.sources.spied;
    const graph = this.graph;
    if (!spied || !graph) return Promise.resolve();
    return this.read(
      'spies',
      (connection) => spied(connection, graph),
      (found) => {
        if (!this.graph) return;
        for (const execution of this.tracer.ingestSpied(found, this.graph)) {
          this.emit(null, { type: 'trace', execution });
        }
      },
    );
  }
}
