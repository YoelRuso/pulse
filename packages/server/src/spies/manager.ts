// Colas espía (ADR 0010). Opcionales: solo existen mientras el usuario las tiene encendidas. Por
// cada tópico estándar y cada bus del grafo, Pulse crea una cola suya, etiquetada y con nombre
// `pulse-spy-…`, que recibe una copia de lo que pasa por ahí. Así se ven los mensajes que entran a
// un tópico o a un bus aunque nadie los deje en una cola. Al apagarlas, al cambiar de conexión y al
// cerrar Pulse se borra todo lo que lleva su etiqueta, y nada más.
import {
  DeleteRuleCommand,
  ListEventBusesCommand,
  ListRulesCommand,
  ListTagsForResourceCommand,
  ListTargetsByRuleCommand,
  PutRuleCommand,
  PutTargetsCommand,
  RemoveTargetsCommand,
  TestEventPatternCommand,
} from '@aws-sdk/client-eventbridge';
import {
  GetSubscriptionAttributesCommand,
  ListSubscriptionsByTopicCommand,
  paginateListSubscriptions,
  SubscribeCommand,
  UnsubscribeCommand,
} from '@aws-sdk/client-sns';
import {
  CreateQueueCommand,
  DeleteMessageBatchCommand,
  DeleteQueueCommand,
  GetQueueAttributesCommand,
  ListQueuesCommand,
  ListQueueTagsCommand,
  ReceiveMessageCommand,
  SetQueueAttributesCommand,
} from '@aws-sdk/client-sqs';
import type { Graph, SpyStatus } from '@pulse/shared';
import { unqualifiedFunctionArn } from '../discovery/arn.js';
import type { AwsClients } from '../discovery/clients.js';
import {
  ALL_EVENTS_PATTERN,
  isSpyName,
  SPY_PREFIX,
  SPY_TAG_KEY,
  SPY_TAG_VALUE,
  spyName,
  spyQueuePolicy,
  type SpyKind,
} from './naming.js';

/** Un mensaje que ha llegado a una cola espía, con a quién lo entrega el tópico o el bus. */
export interface SpiedMessage {
  kind: SpyKind;
  /** ARN del tópico o del bus espiado. */
  source: string;
  messageId: string;
  body: string;
  sentAt: string;
  /** Nodos del grafo a los que se entrega: los que no tienen filtro o cuya regla coincide. */
  targets: string[];
}

/** Lo que el gestor necesita de LocalStack. Las pruebas lo sustituyen por un doble. */
export interface SpyPorts {
  /** Colas `pulse-spy-…` que llevan la etiqueta de Pulse. */
  taggedQueues(): Promise<string[]>;
  createQueue(name: string, policyFor: (queueArn: string) => string): Promise<SpyQueue>;
  deleteQueue(url: string): Promise<void>;
  receive(url: string): Promise<ReceivedMessage[]>;
  deleteMessages(url: string, receiptHandles: string[]): Promise<void>;
  /** Suscripciones SQS a colas espía, de cualquier tópico. */
  spySubscriptions(): Promise<string[]>;
  subscribe(topicArn: string, queueArn: string): Promise<string>;
  unsubscribe(subscriptionArn: string): Promise<void>;
  /** Suscripciones de un tópico: el destino y si filtra mensajes. */
  topicSubscriptions(topicArn: string): Promise<{ endpoint: string; filtered: boolean }[]>;
  /** Reglas `pulse-spy-…` etiquetadas de todos los buses. */
  taggedRules(): Promise<{ name: string; bus: string }[]>;
  putSpyRule(name: string, bus: string, queueArn: string): Promise<void>;
  deleteRule(name: string, bus: string): Promise<void>;
  /** Reglas del usuario activas y con patrón en un bus, con sus destinos. */
  busRules(bus: string): Promise<{ pattern: string; targets: string[] }[]>;
  matches(pattern: string, event: string): Promise<boolean>;
}

export interface SpyQueue {
  url: string;
  arn: string;
}

export interface ReceivedMessage {
  messageId: string;
  body: string;
  sentAt: string;
  receiptHandle: string;
}

/** Lo que Pulse ha creado para un recurso espiado. */
interface Spy {
  kind: SpyKind;
  source: string;
  queue: SpyQueue;
  subscription?: string;
  rule?: { name: string; bus: string };
}

/** Lo que sobrevive en una cola espía si Pulse se cae sin limpiar: poco, para no acumular. */
const SPY_RETENTION_SECONDS = 300;

/** Nombre del bus a partir de su ARN (`…:event-bus/nombre`). */
export function busName(busArn: string): string {
  return busArn.split('event-bus/').at(-1) ?? busArn;
}

/** Lo que se espía de un grafo: los tópicos estándar (no FIFO) y todos los buses. */
export function spyTargets(graph: Graph): { kind: SpyKind; source: string }[] {
  const out: { kind: SpyKind; source: string }[] = [];
  for (const node of graph.nodes) {
    // Un tópico FIFO solo entrega a colas FIFO, y una espía FIFO deduplicaría lo que ve.
    if (node.kind === 'topic' && !node.id.endsWith('.fifo')) {
      out.push({ kind: 'sns', source: node.id });
    }
    if (node.kind === 'eventbus') out.push({ kind: 'events', source: node.id });
  }
  return out.sort((a, b) => a.source.localeCompare(b.source));
}

/** El id del nodo de un destino tal como lo pinta el descubrimiento, si está en el grafo. */
function nodeOf(endpoint: string, ids: ReadonlySet<string>): string | undefined {
  if (ids.has(endpoint)) return endpoint;
  const unqualified = unqualifiedFunctionArn(endpoint);
  return ids.has(unqualified) ? unqualified : undefined;
}

/** Último segmento de un ARN o una URL: el nombre de la cola. */
const lastSegment = (value: string) => value.split(/[:/]/).at(-1) ?? value;

/** Serializa las operaciones: encender, apagar y leer nunca se cruzan. */
class Lock {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work, work);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

export class SpyManager {
  private enabled = false;
  private readonly spies = new Map<string, Spy>();
  private error: string | undefined;
  private readonly lock = new Lock();

  constructor(private readonly ports: SpyPorts) {}

  status(): SpyStatus {
    return {
      enabled: this.enabled,
      spied: this.spies.size,
      ...(this.error !== undefined ? { error: this.error } : {}),
    };
  }

  /** Enciende las espías: limpia lo que quedara de otra vez y crea las del grafo. */
  enable(graph: Graph): Promise<SpyStatus> {
    return this.lock.run(async () => {
      if (!this.enabled) {
        await this.sweep();
        this.enabled = true;
      }
      await this.sync(graph);
      return this.status();
    });
  }

  /** Apaga las espías y borra todo lo que Pulse creó, aunque fuera de una ejecución anterior. */
  disable(): Promise<SpyStatus> {
    return this.lock.run(async () => {
      this.enabled = false;
      this.spies.clear();
      this.error = undefined;
      await this.sweep();
      return this.status();
    });
  }

  /**
   * Lo que ha llegado a las espías desde la lectura anterior. Se reciben y se borran: las colas
   * son de Pulse y nadie más las lee. Antes se ajustan al grafo, por si ha cambiado.
   */
  poll(graph: Graph): Promise<SpiedMessage[]> {
    return this.lock.run(async () => {
      if (!this.enabled) return [];
      await this.sync(graph);
      const ids = new Set(graph.nodes.map((n) => n.id));
      const out: SpiedMessage[] = [];
      for (const spy of this.spies.values()) {
        const received = await this.ports.receive(spy.queue.url);
        if (received.length === 0) continue;
        await this.ports.deleteMessages(
          spy.queue.url,
          received.map((m) => m.receiptHandle),
        );
        const deliver = await this.deliveries(spy, ids);
        for (const m of received) {
          out.push({
            kind: spy.kind,
            source: spy.source,
            messageId: m.messageId,
            body: m.body,
            sentAt: m.sentAt,
            targets: await deliver(m.body),
          });
        }
      }
      return out;
    });
  }

  /** Crea las espías que faltan y quita las de recursos que ya no están. */
  private async sync(graph: Graph): Promise<void> {
    const wanted = spyTargets(graph);
    const keep = new Set(wanted.map((w) => w.source));
    for (const [source, spy] of this.spies) {
      if (keep.has(source)) continue;
      this.spies.delete(source);
      await this.teardown(spy);
    }
    const failures: string[] = [];
    for (const { kind, source } of wanted) {
      if (this.spies.has(source)) continue;
      try {
        this.spies.set(source, await this.create(kind, source));
      } catch (error) {
        failures.push(`${source}: ${(error as Error).message}`);
      }
    }
    this.error = failures.length > 0 ? `No se pudo espiar ${failures.join('; ')}` : undefined;
  }

  private async create(kind: SpyKind, source: string): Promise<Spy> {
    const name = spyName(kind, source);
    const service = kind === 'sns' ? 'sns.amazonaws.com' : 'events.amazonaws.com';
    const queue = await this.ports.createQueue(name, (arn) => spyQueuePolicy(arn, source, service));
    const spy: Spy = { kind, source, queue };
    try {
      if (kind === 'sns') spy.subscription = await this.ports.subscribe(source, queue.arn);
      else {
        const rule = { name, bus: busName(source) };
        await this.ports.putSpyRule(rule.name, rule.bus, queue.arn);
        spy.rule = rule;
      }
    } catch (error) {
      await this.teardown(spy).catch(() => undefined);
      throw error;
    }
    return spy;
  }

  private async teardown(spy: Spy): Promise<void> {
    if (spy.subscription) await this.ports.unsubscribe(spy.subscription);
    if (spy.rule) await this.ports.deleteRule(spy.rule.name, spy.rule.bus);
    await this.ports.deleteQueue(spy.queue.url);
  }

  /** Borra todo lo que lleva el nombre y la etiqueta de Pulse. */
  private async sweep(): Promise<void> {
    for (const sub of await this.ports.spySubscriptions()) await this.ports.unsubscribe(sub);
    for (const rule of await this.ports.taggedRules()) {
      await this.ports.deleteRule(rule.name, rule.bus);
    }
    for (const url of await this.ports.taggedQueues()) await this.ports.deleteQueue(url);
  }

  /**
   * A quién entrega el recurso cada mensaje. Un tópico, a sus suscripciones sin filtro (con
   * filtro, Pulse no adivina). Un bus, a los destinos de las reglas cuyo patrón coincide, según
   * el propio EventBridge.
   */
  private async deliveries(
    spy: Spy,
    ids: ReadonlySet<string>,
  ): Promise<(body: string) => Promise<string[]>> {
    const known = (endpoints: Iterable<string>) => [
      ...new Set([...endpoints].flatMap((e) => nodeOf(e, ids) ?? [])),
    ];
    if (spy.kind === 'sns') {
      const subs = await this.ports.topicSubscriptions(spy.source);
      const targets = known(
        subs.filter((s) => !s.filtered && !isSpyName(s.endpoint)).map((s) => s.endpoint),
      );
      return async () => targets;
    }
    const rules = await this.ports.busRules(busName(spy.source));
    return async (body) => {
      const hits: string[] = [];
      for (const rule of rules) {
        if (await this.ports.matches(rule.pattern, body).catch(() => false)) {
          hits.push(...rule.targets);
        }
      }
      return known(hits);
    };
  }
}

/** Los puertos contra LocalStack, con los clientes de la conexión. */
export function awsSpyPorts(clients: AwsClients): SpyPorts {
  const { sqs, sns, events } = clients;
  const tags = { [SPY_TAG_KEY]: SPY_TAG_VALUE };
  const isTagged = (found: Record<string, string> | undefined) =>
    found?.[SPY_TAG_KEY] === SPY_TAG_VALUE;

  /** Colas `pulse-spy-…`: las etiquetadas por Pulse (URL) y los nombres de las que no. */
  async function spyQueues(): Promise<{ tagged: string[]; untagged: Set<string> }> {
    const tagged: string[] = [];
    const untagged = new Set<string>();
    let NextToken: string | undefined;
    do {
      const r = await sqs.send(
        new ListQueuesCommand({ QueueNamePrefix: SPY_PREFIX, MaxResults: 1000, NextToken }),
      );
      for (const url of r.QueueUrls ?? []) {
        if (!isSpyName(url)) continue;
        const t = await sqs.send(new ListQueueTagsCommand({ QueueUrl: url }));
        if (isTagged(t.Tags)) tagged.push(url);
        else untagged.add(lastSegment(url));
      }
      NextToken = r.NextToken;
    } while (NextToken);
    return { tagged, untagged };
  }

  return {
    async taggedQueues() {
      return (await spyQueues()).tagged;
    },
    async createQueue(name, policyFor) {
      const created = await sqs.send(
        new CreateQueueCommand({
          QueueName: name,
          tags,
          Attributes: { MessageRetentionPeriod: String(SPY_RETENTION_SECONDS) },
        }),
      );
      const url = created.QueueUrl;
      if (!url) throw new Error(`LocalStack no devolvió la URL de ${name}`);
      const attrs = await sqs.send(
        new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ['QueueArn'] }),
      );
      const arn = attrs.Attributes?.QueueArn;
      if (!arn) throw new Error(`LocalStack no devolvió el ARN de ${name}`);
      // La política se pone después: necesita el ARN de la propia cola.
      await sqs.send(
        new SetQueueAttributesCommand({ QueueUrl: url, Attributes: { Policy: policyFor(arn) } }),
      );
      return { url, arn };
    },
    async deleteQueue(url) {
      await sqs.send(new DeleteQueueCommand({ QueueUrl: url }));
    },
    async receive(url) {
      const r = await sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: url,
          MaxNumberOfMessages: 10,
          WaitTimeSeconds: 0,
          MessageSystemAttributeNames: ['SentTimestamp'],
        }),
      );
      return (r.Messages ?? []).flatMap((m) => {
        if (!m.MessageId || !m.ReceiptHandle) return [];
        const sent = Number(m.Attributes?.SentTimestamp);
        return [
          {
            messageId: m.MessageId,
            body: m.Body ?? '',
            sentAt: new Date(Number.isFinite(sent) ? sent : Date.now()).toISOString(),
            receiptHandle: m.ReceiptHandle,
          },
        ];
      });
    },
    async deleteMessages(url, handles) {
      await sqs.send(
        new DeleteMessageBatchCommand({
          QueueUrl: url,
          Entries: handles.map((h, i) => ({ Id: String(i), ReceiptHandle: h })),
        }),
      );
    },
    async spySubscriptions() {
      // Una suscripción no lleva etiquetas: es de Pulse si su cola lo es, o si su cola ya no
      // existe (quedó de una vez que Pulse no pudo limpiar). Nunca la de una cola del usuario
      // que casualmente se llame igual.
      const { tagged, untagged } = await spyQueues();
      const ours = new Set(tagged.map(lastSegment));
      const out: string[] = [];
      for await (const page of paginateListSubscriptions({ client: sns }, {})) {
        for (const s of page.Subscriptions ?? []) {
          if (s.Protocol !== 'sqs' || !s.Endpoint || !s.SubscriptionArn) continue;
          if (!isSpyName(s.Endpoint)) continue;
          const name = lastSegment(s.Endpoint);
          if (ours.has(name) || !untagged.has(name)) out.push(s.SubscriptionArn);
        }
      }
      return out;
    },
    async subscribe(topicArn, queueArn) {
      const r = await sns.send(
        new SubscribeCommand({
          TopicArn: topicArn,
          Protocol: 'sqs',
          Endpoint: queueArn,
          ReturnSubscriptionArn: true,
        }),
      );
      if (!r.SubscriptionArn) throw new Error('LocalStack no devolvió la suscripción');
      return r.SubscriptionArn;
    },
    async unsubscribe(subscriptionArn) {
      await sns.send(new UnsubscribeCommand({ SubscriptionArn: subscriptionArn }));
    },
    async topicSubscriptions(topicArn) {
      const out: { endpoint: string; filtered: boolean }[] = [];
      let NextToken: string | undefined;
      do {
        const r = await sns.send(
          new ListSubscriptionsByTopicCommand({ TopicArn: topicArn, NextToken }),
        );
        for (const s of r.Subscriptions ?? []) {
          if (!s.Endpoint || !s.SubscriptionArn) continue;
          const attrs = await sns.send(
            new GetSubscriptionAttributesCommand({ SubscriptionArn: s.SubscriptionArn }),
          );
          out.push({ endpoint: s.Endpoint, filtered: Boolean(attrs.Attributes?.FilterPolicy) });
        }
        NextToken = r.NextToken;
      } while (NextToken);
      return out;
    },
    async taggedRules() {
      const out: { name: string; bus: string }[] = [];
      const buses = await events.send(new ListEventBusesCommand({}));
      for (const bus of buses.EventBuses ?? []) {
        if (!bus.Name) continue;
        const rules = await events.send(
          new ListRulesCommand({ EventBusName: bus.Name, NamePrefix: SPY_PREFIX }),
        );
        for (const rule of rules.Rules ?? []) {
          if (!rule.Name || !rule.Arn || !isSpyName(rule.Name)) continue;
          const t = await events.send(new ListTagsForResourceCommand({ ResourceARN: rule.Arn }));
          const found = Object.fromEntries((t.Tags ?? []).map((x) => [x.Key, x.Value]));
          if (isTagged(found)) out.push({ name: rule.Name, bus: bus.Name });
        }
      }
      return out;
    },
    async putSpyRule(name, bus, queueArn) {
      await events.send(
        new PutRuleCommand({
          Name: name,
          EventBusName: bus,
          EventPattern: ALL_EVENTS_PATTERN,
          State: 'ENABLED',
          Description: 'Cola espía de Pulse: se borra al apagarla',
          Tags: [{ Key: SPY_TAG_KEY, Value: SPY_TAG_VALUE }],
        }),
      );
      await events.send(
        new PutTargetsCommand({
          Rule: name,
          EventBusName: bus,
          Targets: [{ Id: 'pulse-spy', Arn: queueArn }],
        }),
      );
    },
    async deleteRule(name, bus) {
      const targets = await events.send(
        new ListTargetsByRuleCommand({ Rule: name, EventBusName: bus }),
      );
      const ids = (targets.Targets ?? []).flatMap((t) => (t.Id ? [t.Id] : []));
      if (ids.length > 0) {
        await events.send(new RemoveTargetsCommand({ Rule: name, EventBusName: bus, Ids: ids }));
      }
      await events.send(new DeleteRuleCommand({ Name: name, EventBusName: bus }));
    },
    async busRules(bus) {
      const out: { pattern: string; targets: string[] }[] = [];
      let NextToken: string | undefined;
      do {
        const r = await events.send(new ListRulesCommand({ EventBusName: bus, NextToken }));
        for (const rule of r.Rules ?? []) {
          if (!rule.Name || !rule.EventPattern || rule.State === 'DISABLED') continue;
          if (isSpyName(rule.Name)) continue;
          const t = await events.send(
            new ListTargetsByRuleCommand({ Rule: rule.Name, EventBusName: bus }),
          );
          out.push({
            pattern: rule.EventPattern,
            targets: (t.Targets ?? []).flatMap((x) => (x.Arn ? [x.Arn] : [])),
          });
        }
        NextToken = r.NextToken;
      } while (NextToken);
      return out;
    },
    async matches(pattern, event) {
      const r = await events.send(
        new TestEventPatternCommand({ EventPattern: pattern, Event: event }),
      );
      return r.Result === true;
    },
  };
}
