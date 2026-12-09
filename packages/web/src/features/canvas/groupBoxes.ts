// Cajas de dominio que siguen a sus recursos. ELK las calcula al repartir; después, cada vez que
// se mueve un recurso, la caja se vuelve a ajustar a lo que tiene dentro: crece y encoge. Se
// conserva el margen que dejó ELK alrededor de los recursos, así al empezar coincide con su caja.
// Puro, sin React, para probarlo solo.
import { NODE_HEIGHT, NODE_WIDTH } from './nodeKinds.js';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Lo que hay entre los recursos y el borde de la caja, por cada lado. */
export interface Margin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Los recursos miden siempre lo mismo (ver `nodeKinds.ts`). */
export function membersBounds(positions: readonly { x: number; y: number }[]): Rect | null {
  if (positions.length === 0) return null;
  const xs = positions.map((p) => p.x);
  const ys = positions.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    width: Math.max(...xs) + NODE_WIDTH - x,
    height: Math.max(...ys) + NODE_HEIGHT - y,
  };
}

/** El margen de una caja de ELK respecto a sus recursos. Nunca menos que `min`. */
export function marginOf(box: Rect, members: Rect, min: Margin): Margin {
  return {
    top: Math.max(min.top, members.y - box.y),
    left: Math.max(min.left, members.x - box.x),
    right: Math.max(min.right, box.x + box.width - (members.x + members.width)),
    bottom: Math.max(min.bottom, box.y + box.height - (members.y + members.height)),
  };
}

export function boxAround(members: Rect, margin: Margin): Rect {
  return {
    x: members.x - margin.left,
    y: members.y - margin.top,
    width: members.width + margin.left + margin.right,
    height: members.height + margin.top + margin.bottom,
  };
}

/** Lo mínimo que React Flow necesita de un nodo para ajustar las cajas. */
export interface PlacedNode {
  id: string;
  type?: string | undefined;
  position: { x: number; y: number };
  width?: number | undefined;
  height?: number | undefined;
  data: unknown;
}

const sameRect = (a: Rect, n: PlacedNode) =>
  a.x === n.position.x && a.y === n.position.y && a.width === n.width && a.height === n.height;

/**
 * Ajusta cada caja (`type: 'domain'`, con `data.margin`) a los recursos que contiene según
 * `memberOf` (id de recurso → las cajas que lo contienen, de fuera adentro). Cada caja se ajusta a
 * todos sus recursos, también los de sus subcajas: como su margen ya cuenta el de la subcaja,
 * caja y subcaja crecen a la vez. Una caja que no cambia se devuelve tal cual, para que React
 * Flow no la vuelva a pintar.
 */
export function refitBoxes<T extends PlacedNode>(
  nodes: readonly T[],
  memberOf: ReadonlyMap<string, readonly string[]>,
): T[] {
  const members = new Map<string, { x: number; y: number }[]>();
  for (const n of nodes) {
    for (const box of memberOf.get(n.id) ?? []) {
      members.set(box, [...(members.get(box) ?? []), n.position]);
    }
  }
  let changed = false;
  const next = nodes.map((n) => {
    if (n.type !== 'domain') return n;
    const margin = (n.data as { margin?: Margin }).margin;
    const bounds = membersBounds(members.get(n.id) ?? []);
    if (!margin || !bounds) return n;
    const box = boxAround(bounds, margin);
    if (sameRect(box, n)) return n;
    changed = true;
    return { ...n, position: { x: box.x, y: box.y }, width: box.width, height: box.height };
  });
  return changed ? next : (nodes as T[]);
}
