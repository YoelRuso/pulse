// Vigilante del modo En vivo (ADR 0008). Mientras haya alguna ventana escuchando pregunta a
// LocalStack cada poco y reparte lo que cambia: contadores de las colas, la arquitectura y si
// LocalStack responde. Sin nadie escuchando no hace ninguna petición.
import type { Connection, LiveEvent, QueueStats, Topology } from '@pulse/shared';
import { isNetworkError, LocalStackUnreachableError } from '../discovery/discover.js';

export interface LiveSources {
  queueStats: (connection: Connection) => Promise<Record<string, QueueStats>>;
  topology: (connection: Connection) => Promise<Topology>;
}

export interface LiveHubOptions {
  /** Cada cuánto se leen los contadores. */
  statsMs?: number;
  /** Cada cuánto se vuelve a descubrir la arquitectura. */
  topologyMs?: number;
  /** Fallos que no son de red (un servicio que LocalStack no tiene activo, un fallo de Pulse). */
  onError?: (error: unknown) => void;
  now?: () => Date;
}

type Kind = 'health' | 'topology' | 'stats';
type Listener = (event: LiveEvent) => void;

const unreachable = (error: unknown) =>
  error instanceof LocalStackUnreachableError || isNetworkError(error);

export class LiveHub {
  private readonly listeners = new Set<Listener>();
  private readonly statsMs: number;
  private readonly topologyMs: number;
  private readonly onError: (error: unknown) => void;
  private readonly now: () => Date;
  private timers: ReturnType<typeof setInterval>[] = [];
  /** Lo último de cada tipo, para que una ventana que llega tarde lo vea al momento. */
  private last: Partial<Record<Kind, LiveEvent>> = {};
  private keys: Partial<Record<'topology' | 'stats', string>> = {};
  private reachable: boolean | null = null;
  /** Cambia con cada conexión: lo que responda la anterior ya no vale. */
  private generation = 0;
  /** Lectura en curso de cada tipo y de qué generación, para no solaparlas. */
  private busy: Partial<Record<'topology' | 'stats', number>> = {};
  private lastError = '';

  constructor(
    private readonly sources: LiveSources,
    private readonly connection: () => Connection,
    options: LiveHubOptions = {},
  ) {
    this.statsMs = options.statsMs ?? 2000;
    this.topologyMs = options.topologyMs ?? 15_000;
    this.onError = options.onError ?? (() => undefined);
    this.now = options.now ?? (() => new Date());
  }

  get listening(): number {
    return this.listeners.size;
  }

  /** Empieza a recibir eventos. Devuelve la función para dejar de hacerlo. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    for (const event of Object.values(this.last)) listener(event);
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
  }

  private emit(kind: Kind, event: LiveEvent): void {
    this.last[kind] = event;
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

  private report(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    // Un servicio que falla falla en cada lectura: se cuenta una vez, no cada dos segundos.
    if (message === this.lastError) return;
    this.lastError = message;
    this.onError(error);
  }

  private async read<T>(
    kind: 'topology' | 'stats',
    fetchData: (connection: Connection) => Promise<T>,
    toEvent: (data: T) => { key: string; event: LiveEvent },
  ): Promise<void> {
    const generation = this.generation;
    if (this.busy[kind] === generation) return;
    this.busy[kind] = generation;
    const connection = this.connection();
    try {
      const data = await fetchData(connection);
      if (generation !== this.generation) return;
      this.setReachable(true, connection.endpoint);
      this.lastError = '';
      const { key, event } = toEvent(data);
      if (key === this.keys[kind]) return;
      this.keys[kind] = key;
      this.emit(kind, event);
    } catch (error) {
      if (generation !== this.generation) return;
      if (unreachable(error)) this.setReachable(false, connection.endpoint);
      else this.report(error);
    } finally {
      if (this.busy[kind] === generation) delete this.busy[kind];
    }
  }

  private readStats(): Promise<void> {
    return this.read('stats', this.sources.queueStats, (queues) => ({
      key: JSON.stringify(queues),
      event: { type: 'stats', at: this.now().toISOString(), queues },
    }));
  }

  private readTopology(): Promise<void> {
    return this.read('topology', this.sources.topology, (topology) => ({
      // La hora del descubrimiento cambia siempre: solo cuenta lo que se ha descubierto.
      key: JSON.stringify([topology.graph, topology.issues]),
      event: { type: 'topology', topology },
    }));
  }
}
