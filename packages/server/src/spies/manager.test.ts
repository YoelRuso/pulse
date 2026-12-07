// El gestor de colas espía con un doble de los puertos en memoria: registra cada llamada para
// comprobar qué crea, qué borra y en qué orden, sin LocalStack.
import type { Graph } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { busName, SpyManager, spyTargets, type ReceivedMessage, type SpyPorts } from './manager.js';
import { spyName } from './naming.js';

const arn = (service: string, resource: string) =>
  `arn:aws:${service}:eu-south-2:123456789012:${resource}`;
const BUS = arn('events', 'event-bus/default');
const OWN_BUS = arn('events', 'event-bus/pagos');
const TOPIC_A = arn('sns', 'avisos');
const TOPIC_B = arn('sns', 'pedidos');
const FIFO = arn('sns', 'ordenado.fifo');
const QUEUE_A = arn('sqs', 'cola-a');
const QUEUE_B = arn('sqs', 'cola-b');
const FN = arn('lambda', 'function:procesar');

const node = (id: string, kind: Graph['nodes'][number]['kind']) => ({ id, kind, label: id });
const graphOf = (...nodes: Graph['nodes']): Graph => ({ nodes, edges: [] });

const BASE = graphOf(
  node(TOPIC_B, 'topic'),
  node(TOPIC_A, 'topic'),
  node(BUS, 'eventbus'),
  node(QUEUE_A, 'queue'),
  node(QUEUE_B, 'queue'),
  node(FN, 'lambda'),
);

interface Fake {
  ports: SpyPorts;
  /** Una entrada por llamada: `método:argumento`. */
  calls: string[];
  policies: Map<string, string>;
  pending: Map<string, ReceivedMessage[]>;
  leftovers: { queues: string[]; subs: string[]; rules: { name: string; bus: string }[] };
  subscriptions: Map<string, { endpoint: string; filtered: boolean }[]>;
  busRules: Map<string, { pattern: string; targets: string[] }[]>;
  failSubscribe: Set<string>;
  matchBehaviour: (pattern: string, event: string) => Promise<boolean>;
  receiveGate: { current: Promise<void> };
}

function fake(): Fake {
  const calls: string[] = [];
  const f: Fake = {
    calls,
    policies: new Map(),
    pending: new Map(),
    leftovers: { queues: [], subs: [], rules: [] },
    subscriptions: new Map(),
    busRules: new Map(),
    failSubscribe: new Set(),
    matchBehaviour: async () => true,
    receiveGate: { current: Promise.resolve() },
    ports: undefined as unknown as SpyPorts,
  };
  f.ports = {
    async taggedQueues() {
      calls.push('taggedQueues');
      return f.leftovers.queues;
    },
    async createQueue(name, policyFor) {
      calls.push(`createQueue:${name}`);
      const queue = {
        url: `http://localhost:4566/123456789012/${name}`,
        arn: arn('sqs', name),
      };
      f.policies.set(name, policyFor(queue.arn));
      return queue;
    },
    async deleteQueue(url) {
      calls.push(`deleteQueue:${url.split('/').at(-1)}`);
    },
    async receive(url) {
      calls.push(`receive:${url.split('/').at(-1)}`);
      await f.receiveGate.current;
      const messages = f.pending.get(url) ?? [];
      f.pending.delete(url);
      calls.push(`received:${url.split('/').at(-1)}`);
      return messages;
    },
    async deleteMessages(url, handles) {
      calls.push(`deleteMessages:${url.split('/').at(-1)}:${handles.join(',')}`);
    },
    async spySubscriptions() {
      calls.push('spySubscriptions');
      return f.leftovers.subs;
    },
    async subscribe(topicArn, queueArn) {
      calls.push(`subscribe:${topicArn}`);
      if (f.failSubscribe.has(topicArn)) throw new Error('AuthorizationError');
      return `${topicArn}:sub-${queueArn.split(':').at(-1)}`;
    },
    async unsubscribe(sub) {
      calls.push(`unsubscribe:${sub}`);
    },
    async topicSubscriptions(topicArn) {
      return f.subscriptions.get(topicArn) ?? [];
    },
    async taggedRules() {
      calls.push('taggedRules');
      return f.leftovers.rules;
    },
    async putSpyRule(name, bus, queueArn) {
      calls.push(`putSpyRule:${name}:${bus}:${queueArn}`);
    },
    async deleteRule(name, bus) {
      calls.push(`deleteRule:${name}:${bus}`);
    },
    async busRules(bus) {
      return f.busRules.get(bus) ?? [];
    },
    matches: (pattern, event) => f.matchBehaviour(pattern, event),
  };
  return f;
}

const urlOf = (name: string) => `http://localhost:4566/123456789012/${name}`;
const received = (id: string, body = '{"x":1}'): ReceivedMessage => ({
  messageId: id,
  body,
  sentAt: '2026-12-07T10:00:00.000Z',
  receiptHandle: `rh-${id}`,
});

describe('spyTargets', () => {
  it('espía los tópicos estándar y los buses, y no los tópicos FIFO, las colas ni las Lambdas', () => {
    const graph = graphOf(
      node(FIFO, 'topic'),
      node(QUEUE_A, 'queue'),
      node(FN, 'lambda'),
      node(TOPIC_A, 'topic'),
      node(BUS, 'eventbus'),
    );
    expect(spyTargets(graph)).toEqual([
      { kind: 'events', source: BUS },
      { kind: 'sns', source: TOPIC_A },
    ]);
  });

  it('el orden es estable: por ARN, sin importar el orden del grafo', () => {
    const forward = spyTargets(BASE).map((t) => t.source);
    const reversed = spyTargets({ nodes: [...BASE.nodes].reverse(), edges: [] }).map(
      (t) => t.source,
    );
    expect(forward).toEqual(reversed);
    expect(forward).toEqual([...forward].sort((a, b) => a.localeCompare(b)));
  });

  it('un grafo vacío no espía nada', () => {
    expect(spyTargets(graphOf())).toEqual([]);
  });
});

describe('busName', () => {
  it('saca el nombre del bus por defecto y de uno propio', () => {
    expect(busName(BUS)).toBe('default');
    expect(busName(OWN_BUS)).toBe('pagos');
  });

  it('si no es un ARN de bus devuelve el mismo texto', () => {
    expect(busName('pagos')).toBe('pagos');
  });
});

describe('SpyManager.enable', () => {
  it('barre primero lo de otras veces y luego crea una cola por tópico y por bus', async () => {
    const f = fake();
    f.leftovers = {
      queues: [urlOf('pulse-spy-sns-viejo-00000000')],
      subs: [`${TOPIC_A}:sub-viejo`],
      rules: [{ name: 'pulse-spy-events-viejo-00000000', bus: 'default' }],
    };
    const manager = new SpyManager(f.ports);
    const status = await manager.enable(BASE);

    expect(status).toEqual({ enabled: true, spied: 3 });
    expect(manager.status()).toEqual({ enabled: true, spied: 3 });

    const nameA = spyName('sns', TOPIC_A);
    const nameB = spyName('sns', TOPIC_B);
    const nameBus = spyName('events', BUS);
    const sweepEnd = f.calls.indexOf('deleteQueue:pulse-spy-sns-viejo-00000000');
    expect(f.calls.slice(0, sweepEnd + 1)).toEqual([
      'spySubscriptions',
      `unsubscribe:${TOPIC_A}:sub-viejo`,
      'taggedRules',
      'deleteRule:pulse-spy-events-viejo-00000000:default',
      'taggedQueues',
      'deleteQueue:pulse-spy-sns-viejo-00000000',
    ]);
    expect(f.calls.slice(sweepEnd + 1)).toEqual(
      expect.arrayContaining([
        `createQueue:${nameA}`,
        `subscribe:${TOPIC_A}`,
        `createQueue:${nameB}`,
        `subscribe:${TOPIC_B}`,
        `createQueue:${nameBus}`,
        `putSpyRule:${nameBus}:default:${arn('sqs', nameBus)}`,
      ]),
    );
    expect(f.calls.slice(sweepEnd + 1)).toHaveLength(6);
  });

  it('la política de la cola de un tópico nombra su ARN y a sns.amazonaws.com', async () => {
    const f = fake();
    await new SpyManager(f.ports).enable(BASE);
    const name = spyName('sns', TOPIC_A);
    const policy = f.policies.get(name)!;
    expect(policy).toContain(TOPIC_A);
    expect(policy).toContain('sns.amazonaws.com');
    expect(policy).toContain(arn('sqs', name));
    const busPolicy = f.policies.get(spyName('events', BUS))!;
    expect(busPolicy).toContain('events.amazonaws.com');
    expect(busPolicy).toContain(BUS);
  });

  it('encender dos veces no duplica nada', async () => {
    const f = fake();
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    const before = f.calls.length;
    const status = await manager.enable(BASE);
    expect(status).toEqual({ enabled: true, spied: 3 });
    expect(f.calls.slice(before)).toEqual([]);
    expect(f.calls.filter((c) => c.startsWith('createQueue'))).toHaveLength(3);
  });

  it('un grafo sin tópicos ni buses queda encendido con 0 espiados', async () => {
    const f = fake();
    expect(await new SpyManager(f.ports).enable(graphOf(node(QUEUE_A, 'queue')))).toEqual({
      enabled: true,
      spied: 0,
    });
  });

  it('si falla la suscripción de un tópico borra su cola, lo explica y crea las demás', async () => {
    const f = fake();
    f.failSubscribe.add(TOPIC_A);
    const manager = new SpyManager(f.ports);
    const status = await manager.enable(BASE);

    expect(status.enabled).toBe(true);
    expect(status.spied).toBe(2);
    expect(status.error).toContain(TOPIC_A);
    expect(status.error).toContain('AuthorizationError');
    expect(f.calls).toContain(`deleteQueue:${spyName('sns', TOPIC_A)}`);
    expect(f.calls).toContain(`createQueue:${spyName('sns', TOPIC_B)}`);
    expect(f.calls).toContain(`subscribe:${TOPIC_B}`);
    expect(f.calls).toContain(`createQueue:${spyName('events', BUS)}`);
  });

  it('el error desaparece cuando la siguiente sincronización lo consigue', async () => {
    const f = fake();
    f.failSubscribe.add(TOPIC_A);
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    f.failSubscribe.clear();
    const status = await manager.enable(BASE);
    expect(status).toEqual({ enabled: true, spied: 3 });
  });
});

describe('SpyManager.poll', () => {
  it('sin encender devuelve [] y no llama a receive', async () => {
    const f = fake();
    const manager = new SpyManager(f.ports);
    expect(await manager.poll(BASE)).toEqual([]);
    expect(f.calls).toEqual([]);
  });

  it('recibe, borra con sus receiptHandle y calcula los destinos de un tópico', async () => {
    const f = fake();
    f.subscriptions.set(TOPIC_A, [
      { endpoint: QUEUE_A, filtered: false },
      { endpoint: QUEUE_B, filtered: true },
      { endpoint: arn('sqs', spyName('sns', TOPIC_A)), filtered: false },
      { endpoint: arn('sqs', 'fuera-del-grafo'), filtered: false },
      // Una Lambda con alias o versión se pinta como el nodo sin calificar.
      { endpoint: `${FN}:$LATEST`, filtered: false },
      { endpoint: `${FN}:prod`, filtered: false },
    ]);
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    f.pending.set(urlOf(spyName('sns', TOPIC_A)), [received('m1'), received('m2')]);

    const out = await manager.poll(BASE);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      kind: 'sns',
      source: TOPIC_A,
      messageId: 'm1',
      body: '{"x":1}',
      sentAt: '2026-12-07T10:00:00.000Z',
    });
    // Sin duplicados aunque el alias y $LATEST apunten a la misma función.
    expect(out[0]!.targets).toEqual([QUEUE_A, FN]);
    expect(out[1]!.targets).toEqual([QUEUE_A, FN]);
    expect(f.calls).toContain(`deleteMessages:${spyName('sns', TOPIC_A)}:rh-m1,rh-m2`);
    // Una segunda lectura no repite lo ya recibido.
    expect(await manager.poll(BASE)).toEqual([]);
  });

  it('un tópico sin mensajes no llama a deleteMessages', async () => {
    const f = fake();
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    expect(await manager.poll(BASE)).toEqual([]);
    expect(f.calls.some((c) => c.startsWith('deleteMessages'))).toBe(false);
  });

  it('en un bus entrega a los destinos de las reglas cuyo patrón coincide', async () => {
    const f = fake();
    f.busRules.set('default', [
      { pattern: 'coincide', targets: [QUEUE_A, arn('sqs', 'desconocida')] },
      { pattern: 'no-coincide', targets: [QUEUE_B] },
      { pattern: 'coincide-tambien', targets: [`${FN}:v2`, QUEUE_A] },
    ]);
    f.matchBehaviour = async (pattern) => pattern.startsWith('coincide');
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    f.pending.set(urlOf(spyName('events', BUS)), [received('e1', '{"source":"demo"}')]);

    const [message] = await manager.poll(BASE);
    expect(message).toMatchObject({ kind: 'events', source: BUS, messageId: 'e1' });
    expect(message!.targets).toEqual([QUEUE_A, FN]);
  });

  it('si matches lanza, esa regla se trata como que no coincide', async () => {
    const f = fake();
    f.busRules.set('default', [
      { pattern: 'rota', targets: [QUEUE_B] },
      { pattern: 'buena', targets: [QUEUE_A] },
    ]);
    f.matchBehaviour = async (pattern) => {
      if (pattern === 'rota') throw new Error('InvalidEventPatternException');
      return true;
    };
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    f.pending.set(urlOf(spyName('events', BUS)), [received('e1')]);
    const [message] = await manager.poll(BASE);
    expect(message!.targets).toEqual([QUEUE_A]);
  });

  it('si cambia el grafo y falta un tópico, desmonta su espía', async () => {
    const f = fake();
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    f.calls.length = 0;

    const without = graphOf(...BASE.nodes.filter((n) => n.id !== TOPIC_B));
    await manager.poll(without);

    expect(f.calls).toContain(`unsubscribe:${TOPIC_B}:sub-${spyName('sns', TOPIC_B)}`);
    expect(f.calls).toContain(`deleteQueue:${spyName('sns', TOPIC_B)}`);
    expect(f.calls.some((c) => c === `receive:${spyName('sns', TOPIC_B)}`)).toBe(false);
    expect(manager.status()).toEqual({ enabled: true, spied: 2 });
  });

  it('si un bus desaparece del grafo borra su regla y su cola', async () => {
    const f = fake();
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    f.calls.length = 0;
    await manager.poll(graphOf(...BASE.nodes.filter((n) => n.id !== BUS)));
    const name = spyName('events', BUS);
    expect(f.calls).toContain(`deleteRule:${name}:default`);
    expect(f.calls).toContain(`deleteQueue:${name}`);
  });

  it('si aparece un tópico nuevo en el grafo, lo espía en la siguiente lectura', async () => {
    const f = fake();
    const manager = new SpyManager(f.ports);
    await manager.enable(graphOf(node(TOPIC_A, 'topic')));
    await manager.poll(graphOf(node(TOPIC_A, 'topic'), node(TOPIC_B, 'topic')));
    expect(manager.status()).toEqual({ enabled: true, spied: 2 });
    expect(f.calls).toContain(`subscribe:${TOPIC_B}`);
  });
});

describe('SpyManager.disable', () => {
  it('apaga, olvida las espías y barra lo etiquetado', async () => {
    const f = fake();
    const manager = new SpyManager(f.ports);
    await manager.enable(BASE);
    f.calls.length = 0;
    f.leftovers = {
      queues: [urlOf(spyName('sns', TOPIC_A))],
      subs: [`${TOPIC_A}:sub-x`],
      rules: [{ name: spyName('events', BUS), bus: 'default' }],
    };

    expect(await manager.disable()).toEqual({ enabled: false, spied: 0 });
    expect(manager.status()).toEqual({ enabled: false, spied: 0 });
    expect(f.calls).toEqual([
      'spySubscriptions',
      `unsubscribe:${TOPIC_A}:sub-x`,
      'taggedRules',
      `deleteRule:${spyName('events', BUS)}:default`,
      'taggedQueues',
      `deleteQueue:${spyName('sns', TOPIC_A)}`,
    ]);
    // Apagadas, ya no se lee nada.
    f.calls.length = 0;
    expect(await manager.poll(BASE)).toEqual([]);
    expect(f.calls).toEqual([]);
  });

  it('apagar sin haber encendido también barra y deja el estado apagado', async () => {
    const f = fake();
    expect(await new SpyManager(f.ports).disable()).toEqual({ enabled: false, spied: 0 });
    expect(f.calls).toEqual(['spySubscriptions', 'taggedRules', 'taggedQueues']);
  });
});

describe('SpyManager: serialización', () => {
  it('enable y poll sin await no se cruzan: receive no ocurre antes de que enable termine', async () => {
    const f = fake();
    let release!: () => void;
    // El primer receive esperaría aquí; el gestor no debería llegar a él hasta terminar de encender.
    f.receiveGate.current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const manager = new SpyManager(f.ports);
    const graph = graphOf(node(TOPIC_A, 'topic'));

    const enabling = manager.enable(graph);
    const polling = manager.poll(graph);
    const disabling = manager.disable();

    await enabling;
    // enable ya acabó: la cola existe y poll puede haber empezado, pero disable aún no.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const firstReceive = f.calls.indexOf(`receive:${spyName('sns', TOPIC_A)}`);
    const lastCreate = f.calls.indexOf(`subscribe:${TOPIC_A}`);
    expect(lastCreate).toBeGreaterThan(-1);
    expect(firstReceive).toBeGreaterThan(lastCreate);
    // El barrido de disable espera a que poll termine.
    expect(f.calls.filter((c) => c === 'taggedQueues')).toHaveLength(1);

    release();
    await polling;
    expect(await disabling).toEqual({ enabled: false, spied: 0 });
    expect(f.calls.lastIndexOf('taggedQueues')).toBeGreaterThan(
      f.calls.indexOf('received:' + spyName('sns', TOPIC_A)),
    );
  });

  it('un fallo en una operación no bloquea las siguientes', async () => {
    const f = fake();
    const manager = new SpyManager(f.ports);
    const original = f.ports.spySubscriptions;
    let fail = true;
    f.ports.spySubscriptions = async () => {
      if (fail) throw new Error('caído');
      return original();
    };
    await expect(manager.enable(BASE)).rejects.toThrow('caído');
    fail = false;
    expect(await manager.enable(BASE)).toMatchObject({ enabled: true, spied: 3 });
  });
});
