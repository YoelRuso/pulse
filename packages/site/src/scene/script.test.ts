import { describe, expect, it } from 'vitest';
import { cameraAt, END, frameAt } from './script.js';

describe('cameraAt', () => {
  it('empieza inclinada y lejos, y acaba de frente', () => {
    expect(cameraAt(0)).toMatchObject({ tilt: 1, span: 1500 });
    expect(cameraAt(1).tilt).toBe(0);
    expect(cameraAt(99)).toEqual(cameraAt(END));
  });

  it('no da saltos: de un paso al siguiente se mueve poco', () => {
    let before = cameraAt(0);
    for (let t = 0.005; t <= END; t += 0.005) {
      const now = cameraAt(t);
      expect(Math.hypot(now.x - before.x, now.y - before.y) / now.span).toBeLessThan(0.02);
      before = now;
    }
  });
});

describe('frameAt', () => {
  it('en la portada solo hay tráfico de fondo', () => {
    expect(frameAt(0)).toMatchObject({ ambient: 1, dots: [], nodes: {}, frame: 0 });
  });

  it('el tópico reparte el mensaje en las tres colas', () => {
    expect(frameAt(1.7).dots.map((d) => d.edge)).toEqual(['toBilling', 'toStock', 'toMail']);
  });

  it('mientras espera, la cola lo cuenta y se ve su contenido', () => {
    const f = frameAt(2.6);
    expect(f.queued.billing).toBe(1);
    expect(f.body).toMatchObject({ open: 1, fixed: false });
  });

  it('falla tres veces y acaba en la DLQ, ya fuera de la cola', () => {
    expect([3.1, 3.2, 3.31, 3.46].map((t) => frameAt(t).attempts)).toEqual([0, 1, 2, 3]);
    const f = frameAt(3.9);
    expect(f.nodes).toMatchObject({ charge: 'error', dlq: 'error' });
    expect(f.queued).toMatchObject({ billing: 0, dlq: 1 });
  });

  it('al reenviarlo corregido llega hasta el bucket', () => {
    expect(frameAt(4.25).body).toMatchObject({ open: 1, fixed: true, pressed: false });
    const f = frameAt(4.95);
    expect(f.nodes).toMatchObject({ charge: 'ok', invoices: 'ok' });
    expect(f.edges).toMatchObject({ charge: 'ok', invoice: 'ok' });
    // El que falló sigue en la DLQ: reenviar no lo borra.
    expect(f.queued.dlq).toBe(1);
  });

  it('acaba con todo dentro del marco', () => {
    expect(frameAt(END)).toMatchObject({ frame: 1, ambient: 1, focus: 0 });
  });

  it('ningún valor se sale de sus límites', () => {
    for (let t = -1; t <= END + 1; t += 0.01) {
      const f = frameAt(t);
      for (const v of [f.ambient, f.focus, f.frame, f.body.open, ...f.dots.map((d) => d.at)]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});
