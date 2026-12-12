import { beforeEach, describe, expect, it } from 'vitest';
import {
  DRAFT_EDGE_PREFIX,
  DRAFT_NODE_PREFIX,
  draftReducers,
  isDraftEdgeId,
  isDraftNodeId,
  useDraftStore,
} from './draft.js';

const KEY = 'en-vivo:urbanmove';

describe('useDraftStore', () => {
  beforeEach(() => {
    useDraftStore.setState({ drafts: {}, activeKey: null, draftMode: false });
  });

  it('crea nodos borrador con ids únicos y nombres sin colisión', () => {
    const a = useDraftStore.getState().addNode(KEY, 'lambda', { x: 10.4, y: 20.6 });
    const b = useDraftStore.getState().addNode(KEY, 'lambda', { x: 40, y: 50 });
    expect(isDraftNodeId(a.id)).toBe(true);
    expect(isDraftNodeId(b.id)).toBe(true);
    expect(a.id).not.toBe(b.id);
    expect(a.label).toBe('lambda');
    expect(b.label).toBe('lambda-2');
    expect(a.position).toEqual({ x: 10, y: 21 });
  });

  it('edita y mueve nodos borrador', () => {
    const n = useDraftStore.getState().addNode(KEY, 'queue', { x: 0, y: 0 });
    useDraftStore
      .getState()
      .updateNode(KEY, n.id, { label: 'pagos-q', subtitle: 'Cola nueva', kind: 'topic' });
    useDraftStore.getState().moveNodes(KEY, { [n.id]: { x: 120, y: 80 } });
    const stored = useDraftStore.getState().drafts[KEY]?.nodes[0];
    expect(stored).toMatchObject({
      id: n.id,
      kind: 'topic',
      label: 'pagos-q',
      subtitle: 'Cola nueva',
      position: { x: 120, y: 80 },
    });
  });

  it('añade conexiones sin bucles ni duplicados y las borra al quitar su nodo', () => {
    const n = useDraftStore.getState().addNode(KEY, 'lambda', { x: 0, y: 0 });
    expect(useDraftStore.getState().addEdge(KEY, n.id, n.id)).toBeNull();
    const edge = useDraftStore.getState().addEdge(KEY, n.id, 'arn:aws:sqs:us-east-1:0:real');
    expect(edge).not.toBeNull();
    expect(isDraftEdgeId(edge!.id)).toBe(true);
    expect(useDraftStore.getState().addEdge(KEY, n.id, 'arn:aws:sqs:us-east-1:0:real')).toBeNull();

    useDraftStore.getState().removeNode(KEY, n.id);
    expect(useDraftStore.getState().drafts[KEY]).toBeUndefined();
  });

  it('clearDraft limpia solo el lienzo indicado', () => {
    useDraftStore.getState().addNode(KEY, 'bucket', { x: 0, y: 0 });
    useDraftStore.getState().addNode('otro', 'bucket', { x: 0, y: 0 });
    useDraftStore.getState().clearDraft(KEY);
    expect(useDraftStore.getState().drafts[KEY]).toBeUndefined();
    expect(useDraftStore.getState().drafts.otro?.nodes).toHaveLength(1);
  });
});

describe('draftReducers.restore', () => {
  it('descarta entradas corruptas y conserva las válidas', () => {
    const restored = draftReducers.restore({
      [KEY]: {
        nodes: [
          { id: `${DRAFT_NODE_PREFIX}1`, kind: 'lambda', label: 'ok', position: { x: 1, y: 2 } },
          { id: 'real-id', kind: 'lambda', label: 'no', position: { x: 1, y: 2 } },
          { id: `${DRAFT_NODE_PREFIX}2`, kind: 'inventado', label: 'no', position: { x: 1, y: 2 } },
          { id: `${DRAFT_NODE_PREFIX}3`, kind: 'queue', label: 'no', position: { x: NaN, y: 2 } },
        ],
        edges: [
          { id: `${DRAFT_EDGE_PREFIX}1`, source: `${DRAFT_NODE_PREFIX}1`, target: 'real' },
          { id: `${DRAFT_EDGE_PREFIX}2`, source: 'a', target: 'a' },
          { id: 'bad-edge', source: 'a', target: 'b' },
        ],
      },
      roto: 'no es un objeto',
    });
    expect(restored[KEY]?.nodes).toHaveLength(1);
    expect(restored[KEY]?.edges).toHaveLength(1);
    expect(restored.roto).toBeUndefined();
  });
});
