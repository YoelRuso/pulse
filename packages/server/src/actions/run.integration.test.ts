// Acciones contra la arquitectura de ejemplo de `infra/localstack`. Se salta si LocalStack no está
// levantado, como en la CI. Se eligen acciones que no disparan el flujo de pedidos: la cola de
// notificaciones no la consume nadie, la Lambda recibe un lote vacío y el evento no lo filtra
// ninguna regla.
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { createClients } from '../discovery/clients.js';
import { collectSqs } from '../discovery/sqs.js';
import { collectQueueStats, translateQueueStats } from '../live/queueStats.js';
import { awsActionPorts, runAction, TargetNotFoundError } from './run.js';

const config = loadConfig({});

async function localStackIsUp(): Promise<boolean> {
  try {
    const res = await fetch(`${config.endpoint}/_localstack/init/ready`, {
      signal: AbortSignal.timeout(1000),
    });
    const ready = (await res.json()) as { completed?: boolean };
    return res.ok && ready.completed === true;
  } catch {
    return false;
  }
}

const up = await localStackIsUp();

describe.runIf(up)('acciones contra LocalStack', () => {
  const clients = createClients(config);
  const ports = awsActionPorts(clients);

  /** ARN de la cola de notificaciones y su cuenta, que no se supone. */
  async function notifications() {
    const queues = await collectSqs(clients.sqs, ['QueueArn']);
    const arn = queues
      .map((q) => q.attributes.QueueArn)
      .find((a) => a?.endsWith(':demo-notifications-queue'));
    if (!arn) throw new Error('Falta demo-notifications-queue: pnpm infra:reset');
    const account = arn.split(':')[4] ?? '';
    const visible = async () =>
      translateQueueStats(await collectQueueStats(clients.sqs))[arn]?.visible ?? 0;
    return { arn, account, visible };
  }

  async function eventually(check: () => Promise<boolean>, ms = 5000) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await check()) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }

  it('un mensaje enviado a una cola sube su contador', async () => {
    const { arn, visible } = await notifications();
    const before = await visible();
    const { id } = await runAction(ports, {
      action: 'sqs-send',
      target: arn,
      body: '{"prueba":"pulse"}',
    });
    expect(id).not.toBe('');
    expect(await visible()).toBe(before + 1);
  });

  it('subir un objeto al bucket dispara su notificación a la cola', async () => {
    const { visible } = await notifications();
    const before = await visible();
    const { id } = await runAction(ports, {
      action: 's3-put',
      target: 'arn:aws:s3:::demo-receipts',
      key: 'pulse-pruebas/integracion.json',
      body: '{"prueba":"pulse"}',
      contentType: 'application/json',
    });
    expect(id).not.toBe('');
    expect(await eventually(async () => (await visible()) > before)).toBe(true);
  });

  it('invoca la Lambda y devuelve su respuesta y su log', async () => {
    const { account } = await notifications();
    const result = await runAction(ports, {
      action: 'lambda-invoke',
      target: `arn:aws:lambda:${config.region}:${account}:function:demo-process-order`,
      payload: '{"Records":[]}',
    });
    expect(result.failed).toBeUndefined();
    expect(JSON.parse(result.output ?? '')).toEqual({ ok: true });
  }, 40_000);

  it('pone un evento en el bus por defecto', async () => {
    const { account } = await notifications();
    const { id } = await runAction(ports, {
      action: 'events-put',
      target: `arn:aws:events:${config.region}:${account}:event-bus/default`,
      source: 'pulse.integracion',
      detailType: 'Prueba',
      detail: '{"prueba":true}',
    });
    expect(id).not.toBe('');
  });

  it('no hace nada sobre lo que no existe', async () => {
    const { account } = await notifications();
    await expect(
      runAction(ports, {
        action: 'sns-publish',
        target: `arn:aws:sns:${config.region}:${account}:no-existe`,
        body: 'x',
      }),
    ).rejects.toBeInstanceOf(TargetNotFoundError);
    await expect(
      runAction(ports, {
        action: 'lambda-invoke',
        target: `arn:aws:lambda:${config.region}:${account}:function:no-existe`,
        payload: '{}',
      }),
    ).rejects.toBeInstanceOf(TargetNotFoundError);
  });
});
