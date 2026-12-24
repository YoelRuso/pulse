// Programaciones de EventBridge Scheduler: programación → destino (docs/design.md, sección 3).
import {
  paginateListSchedules,
  type ScheduleSummary,
  type SchedulerClient,
} from '@aws-sdk/client-scheduler';
import { parseArn, unqualifiedFunctionArn } from './arn.js';
import { discoveredEdge, type Discoverer, type Fragment } from './fragment.js';

export async function collectScheduler(client: SchedulerClient): Promise<ScheduleSummary[]> {
  const schedules: ScheduleSummary[] = [];
  for await (const page of paginateListSchedules({ client }, {})) {
    schedules.push(...(page.Schedules ?? []));
  }
  return schedules;
}

/**
 * Los destinos universales (`arn:aws:scheduler:::aws-sdk:servicio:acción`) llaman a una API, no
 * a un recurso: el recurso va en los parámetros y no se pinta.
 */
function isUniversalTarget(value: string): boolean {
  const arn = parseArn(value);
  return arn?.service === 'scheduler' && arn.resource.startsWith('aws-sdk:');
}

export function translateScheduler(schedules: readonly ScheduleSummary[]): Fragment {
  const fragment: Fragment = { nodes: [], edges: [] };
  for (const s of schedules) {
    if (!s.Arn || !s.Name) continue;
    fragment.nodes.push({
      id: s.Arn,
      kind: 'schedule',
      label: s.Name,
      subtitle: s.GroupName && s.GroupName !== 'default' ? `Grupo ${s.GroupName}` : 'Programación',
      resource: s.Arn,
    });
    const target = s.Target?.Arn;
    if (s.State === 'DISABLED' || !target || isUniversalTarget(target)) continue;
    fragment.edges.push(discoveredEdge(s.Arn, unqualifiedFunctionArn(target)));
  }
  return fragment;
}

export function schedulerDiscoverer(client: SchedulerClient): Discoverer {
  return {
    service: 'EventBridge Scheduler',
    run: async () => translateScheduler(await collectScheduler(client)),
  };
}
