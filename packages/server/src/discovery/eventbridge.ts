// Buses de EventBridge y sus reglas: bus → destino si la regla filtra eventos, y una
// programación → destino si la regla se dispara por tiempo (docs/design.md, sección 3).
import {
  ListEventBusesCommand,
  ListRulesCommand,
  ListTargetsByRuleCommand,
  type EventBridgeClient,
  type EventBus,
  type Rule,
  type Target,
} from '@aws-sdk/client-eventbridge';
import { isSpyName } from '../spies/naming.js';
import { unqualifiedFunctionArn } from './arn.js';
import { discoveredEdge, type Discoverer, type Fragment } from './fragment.js';

export interface RuleSnapshot {
  rule: Rule;
  targets: Target[];
}

export interface EventBridgeSnapshot {
  buses: EventBus[];
  rules: RuleSnapshot[];
}

/** Recorre una lista paginada con `NextToken` (este cliente no trae paginadores). */
async function allPages<T>(
  fetchPage: (token: string | undefined) => Promise<{ items: T[]; next?: string | undefined }>,
): Promise<T[]> {
  const out: T[] = [];
  let token: string | undefined;
  do {
    const page = await fetchPage(token);
    out.push(...page.items);
    token = page.next;
  } while (token);
  return out;
}

export async function collectEventBridge(client: EventBridgeClient): Promise<EventBridgeSnapshot> {
  const buses = await allPages(async (NextToken) => {
    const r = await client.send(new ListEventBusesCommand({ NextToken }));
    return { items: r.EventBuses ?? [], next: r.NextToken };
  });
  const perBus = await Promise.all(
    buses.map(async ({ Name: EventBusName }) => {
      const rules = await allPages(async (NextToken) => {
        const r = await client.send(new ListRulesCommand({ EventBusName, NextToken }));
        return { items: r.Rules ?? [], next: r.NextToken };
      });
      return Promise.all(
        rules.map(async (rule) => ({
          rule,
          targets: await allPages(async (NextToken) => {
            const r = await client.send(
              new ListTargetsByRuleCommand({ Rule: rule.Name, EventBusName, NextToken }),
            );
            return { items: r.Targets ?? [], next: r.NextToken };
          }),
        })),
      );
    }),
  );
  return { buses, rules: perBus.flat() };
}

export function translateEventBridge({ buses, rules }: EventBridgeSnapshot): Fragment {
  const fragment: Fragment = { nodes: [], edges: [] };
  const busArn = new Map(buses.flatMap((b) => (b.Name && b.Arn ? [[b.Name, b.Arn] as const] : [])));
  const usedBuses = new Set<string>();

  for (const { rule, targets } of rules) {
    // Una regla desactivada no entrega nada: no se pinta como conexión.
    if (rule.State === 'DISABLED' || !rule.Arn) continue;
    // Las reglas espía las crea Pulse: ni ellas ni sus destinos son del usuario.
    if (isSpyName(rule.Name ?? rule.Arn)) continue;
    let source: string | undefined;
    if (rule.ScheduleExpression) {
      source = rule.Arn;
      fragment.nodes.push({
        id: source,
        kind: 'schedule',
        label: rule.Name ?? source,
        subtitle: rule.ScheduleExpression,
        resource: source,
      });
    } else {
      source = busArn.get(rule.EventBusName ?? 'default');
      if (source) usedBuses.add(source);
    }
    if (!source) continue;
    for (const t of targets) {
      if (t.Arn) fragment.edges.push(discoveredEdge(source, unqualifiedFunctionArn(t.Arn)));
    }
  }

  for (const bus of buses) {
    if (!bus.Name || !bus.Arn) continue;
    // El bus por defecto existe siempre: solo se pinta si alguna regla lo usa.
    if (bus.Name === 'default' && !usedBuses.has(bus.Arn)) continue;
    fragment.nodes.push({
      id: bus.Arn,
      kind: 'eventbus',
      label: bus.Name,
      subtitle: 'Bus de eventos',
      resource: bus.Arn,
    });
  }
  return fragment;
}

export function eventBridgeDiscoverer(client: EventBridgeClient): Discoverer {
  return {
    service: 'EventBridge',
    run: async () => translateEventBridge(await collectEventBridge(client)),
  };
}
