import { describe, expect, it } from 'vitest';
import { LambdaLogReader, LogCursor, type LogEvent } from './lambdaLogs.js';

const G = '/aws/lambda/order-worker';
const RID = '696cab37-86bc-40d2-8408-253c30044398';
let n = 0;
const ev = (message: string, timestamp: number, over: Partial<LogEvent> = {}): LogEvent => ({
  group: G,
  stream: 's1',
  eventId: `e${(n += 1)}`,
  timestamp,
  message,
  ...over,
});
const start = (id: string) => `START RequestId: ${id} Version: $LATEST\n`;
const end = (id: string) => `END RequestId: ${id}\n`;
const report = (id: string, ms = '2.48') =>
  `REPORT RequestId: ${id}\tDuration: ${ms} ms\tBilled Duration: 3 ms\tMemory Size: 128 MB\tMax Memory Used: 128 MB\tInit Duration: 146.02 ms\t\n`;

const T0 = Date.parse('2026-12-07T10:00:00.000Z');

describe('LambdaLogReader', () => {
  it('Python correcto', () => {
    const r = new LambdaLogReader();
    const out = r.read(
      [
        ev(start(RID), T0),
        ev('{"correlationId": "corr-ord-1", "event": "OrderProcessed"}\n', T0 + 1),
        ev(end(RID), T0 + 2),
        ev(report(RID), T0 + 3),
      ],
      T0 + 10,
    );
    expect(out).toEqual([
      {
        functionName: 'order-worker',
        requestId: RID,
        startedAt: '2026-12-07T10:00:00.000Z',
        durationMs: 2.48,
        failed: false,
        correlationId: 'corr-ord-1',
        event: 'OrderProcessed',
      },
    ]);
  });

  it('Python con error y traceback: la primera línea y recortada', () => {
    const r = new LambdaLogReader();
    const long = 'x'.repeat(600);
    const out = r.read(
      [
        ev(start(RID), T0),
        ev(
          `[ERROR] ValueError: Pedido ord-1 marcado para fallar  \rTraceback (most recent call last):\r  File "/var/task/h.py", line 3\n`,
          T0 + 1,
        ),
        ev(end(RID), T0 + 2),
        ev(report(RID), T0 + 3),
      ],
      T0 + 10,
    );
    expect(out[0]?.failed).toBe(true);
    expect(out[0]?.error).toBe(
      'ValueError: Pedido ord-1 marcado para fallar'.replace(/^/, '[ERROR] '),
    );

    const r2 = new LambdaLogReader();
    const out2 = r2.read(
      [ev(start(RID), T0), ev(`[ERROR] ${long}`, T0 + 1), ev(report(RID), T0 + 2)],
      T0 + 10,
    );
    expect(out2[0]?.error).toHaveLength(500);
  });

  it('timeout y Traceback sin [ERROR] cuentan como fallo', () => {
    const r = new LambdaLogReader();
    const out = r.read(
      [
        ev(start(RID), T0),
        ev('2026-12-07T10:00:03.000Z Task timed out after 3.00 seconds', T0 + 1),
        ev(report(RID), T0 + 2),
      ],
      T0 + 10,
    );
    expect(out[0]).toMatchObject({
      failed: true,
      error: expect.stringContaining('Task timed out'),
    });
  });

  it('Node con requestId en cada línea, sin START visto', () => {
    const r = new LambdaLogReader();
    const out = r.read(
      [
        ev(`2026-12-07T10:00:00.000Z\t${RID}\tINFO\t{"traceId":"t-9","type":"Shipped"}\n`, T0),
        ev(`2026-12-07T10:00:00.100Z\t${RID}\tERROR\tboom\nstack...\n`, T0 + 1),
        ev(end(RID), T0 + 2),
        ev(report(RID, '10.5'), T0 + 3),
      ],
      T0 + 10,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      requestId: RID,
      failed: true,
      error: 'boom',
      correlationId: 't-9',
      event: 'Shipped',
      durationMs: 10.5,
    });
  });

  it('dos invocaciones intercaladas en streams distintos', () => {
    const A = 'aaaaaaaa-0000-0000-0000-000000000000';
    const B = 'bbbbbbbb-0000-0000-0000-000000000000';
    const r = new LambdaLogReader();
    const out = r.read(
      [
        ev(start(A), T0, { stream: 'a' }),
        ev(start(B), T0 + 1, { stream: 'b' }),
        ev('{"correlationId":"cA"}', T0 + 2, { stream: 'a' }),
        ev('[ERROR] fallo B', T0 + 3, { stream: 'b' }),
        ev('{"correlationId":"cB"}', T0 + 4, { stream: 'b' }),
        ev(report(A), T0 + 5, { stream: 'a' }),
        ev(report(B), T0 + 6, { stream: 'b' }),
      ],
      T0 + 10,
    );
    expect(out.find((i) => i.requestId === A)).toMatchObject({
      correlationId: 'cA',
      failed: false,
    });
    expect(out.find((i) => i.requestId === B)).toMatchObject({ correlationId: 'cB', failed: true });
  });

  it('invocación partida entre dos lecturas', () => {
    const r = new LambdaLogReader();
    expect(
      r.read([ev(start(RID), T0), ev('{"correlationId":"c1","event":"X"}', T0 + 1)], T0 + 5),
    ).toEqual([]);
    const out = r.read([ev(end(RID), T0 + 20), ev(report(RID), T0 + 21)], T0 + 30);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ correlationId: 'c1', event: 'X', failed: false });
    // Ya emitida: no se repite.
    expect(r.read([], T0 + 40)).toEqual([]);
  });

  it('descarta la pendiente caducada', () => {
    const r = new LambdaLogReader({ maxPendingMs: 1000 });
    r.read([ev(start(RID), T0)], T0 + 500);
    r.read([], T0 + 2000);
    expect(r.read([ev(report(RID), T0 + 2500)], T0 + 2600)).toEqual([]);
  });
});

describe('LogCursor', () => {
  it('la primera vez pide desde el lookback', () => {
    const c = new LogCursor({ lookbackMs: 1000 });
    expect(c.startTime(G, 10_000)).toBe(9000);
    expect(new LogCursor().startTime(G, 1_000_000)).toBe(700_000);
  });

  it('no repite eventos y distingue por eventId los del mismo timestamp', () => {
    const c = new LogCursor({ slackMs: 1000 });
    const a = ev('a', 100, { eventId: 'A' });
    const b = ev('b', 100, { eventId: 'B' });
    expect(c.accept([a])).toEqual([a]);
    // Vuelve a pedir con margen: lo repetido se reconoce por su eventId.
    expect(c.startTime(G, 999)).toBe(-900);
    expect(c.accept([a, b])).toEqual([b]);
    expect(c.accept([a, b])).toEqual([]);
    // Otro stream vuelca tarde un evento más antiguo que el último visto: no se pierde.
    const late = ev('c', 50, { eventId: 'C' });
    expect(c.accept([late, a])).toEqual([late]);
  });

  it('olvida los eventId que quedan fuera de la ventana de relectura', () => {
    const c = new LogCursor({ slackMs: 100 });
    const old = ev('a', 0, { eventId: 'A' });
    c.accept([old]);
    c.accept([ev('b', 1000, { eventId: 'B' })]);
    expect(c.startTime(G, 2000)).toBe(900);
    // Ya no se pediría; si llegara, contaría como nuevo.
    expect(c.accept([old])).toEqual([old]);
  });

  it('avanza por grupo y ordena por timestamp', () => {
    const c = new LogCursor({ lookbackMs: 1000, slackMs: 0 });
    const g2 = '/aws/lambda/other';
    const out = c.accept([
      ev('x', 300, { eventId: 'x' }),
      ev('y', 200, { eventId: 'y', group: g2 }),
      ev('z', 100, { eventId: 'z' }),
    ]);
    expect(out.map((e) => e.eventId)).toEqual(['z', 'y', 'x']);
    expect(c.startTime(G, 5000)).toBe(300);
    expect(c.startTime(g2, 5000)).toBe(200);
    expect(c.startTime('/aws/lambda/nuevo', 5000)).toBe(4000);
  });
});

describe('LambdaLogReader con ruta del proyecto', () => {
  const lines = [
    ev(start(RID), T0),
    ev('{"correlationId": "habitual", "meta": {"traceId": "del-proyecto"}}\n', T0 + 1),
    ev(end(RID), T0 + 2),
    ev(report(RID), T0 + 3),
  ];

  it('el identificador sale de la ruta y no de los nombres habituales', () => {
    const r = new LambdaLogReader({ correlationKeys: () => ['meta', 'traceId'] });
    expect(r.read(lines, T0 + 10)[0]?.correlationId).toBe('del-proyecto');
  });

  it('si la ruta no existe en la línea usa los nombres habituales', () => {
    const r = new LambdaLogReader({ correlationKeys: () => ['otra', 'ruta'] });
    expect(r.read(lines, T0 + 10)[0]?.correlationId).toBe('habitual');
  });
});
