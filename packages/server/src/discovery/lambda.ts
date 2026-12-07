// Funciones Lambda y lo que las dispara: cola, stream o tabla → Lambda (README, sección 3).
import {
  paginateListEventSourceMappings,
  paginateListFunctions,
  type EventSourceMappingConfiguration,
  type FunctionConfiguration,
  type LambdaClient,
} from '@aws-sdk/client-lambda';
import { unqualifiedFunctionArn } from './arn.js';
import { discoveredEdge, type Discoverer, type Fragment } from './fragment.js';

export interface LambdaSnapshot {
  functions: FunctionConfiguration[];
  mappings: EventSourceMappingConfiguration[];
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
  return { functions, mappings };
}

export function translateLambda({ functions, mappings }: LambdaSnapshot): Fragment {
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
  return fragment;
}

export function lambdaDiscoverer(client: LambdaClient): Discoverer {
  return { service: 'Lambda', run: async () => translateLambda(await collectLambda(client)) };
}
