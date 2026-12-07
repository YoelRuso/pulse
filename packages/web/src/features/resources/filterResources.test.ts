import type { GraphNode } from '@pulse/shared';
import { describe, expect, it } from 'vitest';
import { filterResources, normalize } from './filterResources.js';

const nodes: GraphNode[] = [
  { id: 'q2', kind: 'queue', label: 'pagos' },
  {
    id: 'q1',
    kind: 'queue',
    label: 'historial-dlq',
    resource: 'arn:aws:sqs:us-east-1:000:historial-dlq',
  },
  { id: 'l1', kind: 'lambda', label: 'Validar trámite' },
  { id: 't1', kind: 'topic', label: 'viajes' },
];

describe('normalize', () => {
  it('quita mayúsculas y tildes', () => {
    expect(normalize('Trámite ÚNICO')).toBe('tramite unico');
  });
});

describe('filterResources', () => {
  it('agrupa por tipo en el orden de los tipos y ordena por nombre', () => {
    const groups = filterResources(nodes, '');
    expect(groups.map((g) => g.kind)).toEqual(['topic', 'queue', 'lambda']);
    expect(groups.find((g) => g.kind === 'queue')?.nodes.map((n) => n.id)).toEqual(['q1', 'q2']);
  });

  it('busca sin distinguir mayúsculas ni tildes', () => {
    const groups = filterResources(nodes, 'TRAMITE');
    expect(groups.flatMap((g) => g.nodes.map((n) => n.id))).toEqual(['l1']);
  });

  it('busca también en el identificador del recurso y en el tipo', () => {
    expect(filterResources(nodes, 'arn:aws:sqs').flatMap((g) => g.nodes)).toHaveLength(1);
    expect(filterResources(nodes, 'cola sqs').flatMap((g) => g.nodes)).toHaveLength(2);
  });

  it('sin resultados devuelve una lista vacía', () => {
    expect(filterResources(nodes, 'no-existe')).toEqual([]);
  });
});
