// Funciones Lambda, lo que las dispara (cola, stream o tabla → Lambda) y adónde mandan el
// resultado de una invocación asíncrona (Lambda → destino) (docs/design.md, sección 3).
import {
  paginateListEventSourceMappings,
  paginateListFunctionEventInvokeConfigs,
  paginateListFunctions,
  type EventSourceMappingConfiguration,
  type FunctionConfiguration,
  type FunctionEventInvokeConfig,
  type LambdaClient,
} from '@aws-sdk/client-lambda';
import { unqualifiedFunctionArn } from './arn.js';
import { discoveredEdge, type Discoverer, type Fragment } from './fragment.js';

export interface LambdaSnapshot {
  functions: FunctionConfiguration[];
  mappings: EventSourceMappingConfiguration[];
  /** Destinos de éxito y de fallo de las invocaciones asíncronas. */
  invokeConfigs: FunctionEventInvokeConfig[];
}

export async function collectLambda(client: LambdaClient): Promise<LambdaSnapshot> {
  const functions: FunctionConfiguration[] = [];
  for await (const page of paginateListFunctions({ client }, {})) {
    functions.push(...(page.Functions ?? []));
  }
  const mappings: EventSourceMappingConfiguration[] = [];
  for await (const page of paginateListEventSourceMappings({ client }, {})) {
    mappings.push(...(page.EventSourceMappings ?? []));
  }
  const invokeConfigs = await Promise.all(
    functions.map(async ({ FunctionName }) => {
      const configs: FunctionEventInvokeConfig[] = [];
      const pages = paginateListFunctionEventInvokeConfigs({ client }, { FunctionName });
      for await (const page of pages) configs.push(...(page.FunctionEventInvokeConfigs ?? []));
      return configs;
    }),
  );
  return { functions, mappings, invokeConfigs: invokeConfigs.flat() };
}

export function translateLambda({ functions, mappings, invokeConfigs }: LambdaSnapshot): Fragment {
  const fragment: Fragment = { nodes: [], edges: [] };

  for (const fn of functions) {
    if (!fn.FunctionArn || !fn.FunctionName) continue;
    const id = unqualifiedFunctionArn(fn.FunctionArn);
    fragment.nodes.push({
      id,
      kind: 'lambda',
      label: fn.FunctionName,
      // Las funciones en imagen de contenedor no tienen runtime.
      subtitle: fn.Runtime ?? fn.PackageType ?? 'Lambda',
      resource: id,
    });
  }

  for (const m of mappings) {
    // Una asignación desactivada no entrega nada: no se pinta como conexión.
    if (!m.EventSourceArn || !m.FunctionArn || m.State === 'Disabled') continue;
    fragment.edges.push(discoveredEdge(m.EventSourceArn, unqualifiedFunctionArn(m.FunctionArn)));
  }

  for (const c of invokeConfigs) {
    if (!c.FunctionArn) continue;
    const source = unqualifiedFunctionArn(c.FunctionArn);
    const { OnSuccess, OnFailure } = c.DestinationConfig ?? {};
    for (const target of [OnSuccess?.Destination, OnFailure?.Destination]) {
      if (target) fragment.edges.push(discoveredEdge(source, unqualifiedFunctionArn(target)));
    }
  }
  return fragment;
}

export function lambdaDiscoverer(client: LambdaClient): Discoverer {
  return { service: 'Lambda', run: async () => translateLambda(await collectLambda(client)) };
}
