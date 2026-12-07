// Acciones contra la arquitectura de ejemplo de `infra/localstack`. Se salta si LocalStack no está
// levantado, como en la CI. Se eligen acciones que no disparan el flujo de pedidos: la cola de
// notificaciones no la consume nadie, la Lambda recibe un lote vacío y el evento no lo filtra
// ninguna regla.
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { createClients } from '../discovery/clients.js';
import { collectSqs } from '../discovery/sqs.js';
import { collectPeek, translatePeek } from '../trace/peek.js';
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
    // Otras pruebas (el recorrido en vivo) escriben en esta cola a la vez: no se cuentan los
    // mensajes, se busca el propio. Se lee sin consumir, así que no molesta a nadie.
    const has = async (match: (m: { messageId: string; body: string }) => boolean) =>
      translatePeek(await collectPeek(clients.sqs, config.endpoint)).some(
        (m) => m.queue === arn && match(m),
      );
    return { arn, account, has };
  }

  async function eventually(check: () => Promise<boolean>, ms = 5000) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await check()) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }

  it('un mensaje enviado a una cola llega a ella', async () => {
    const { arn, has } = await notifications();
    const { id } = await runAction(ports, {
      action: 'sqs-send',
      target: arn,
      body: '{"prueba":"pulse"}',
    });
    expect(id).not.toBe('');
    expect(await eventually(() => has((m) => m.messageId === id))).toBe(true);
  });

  it('subir un objeto al bucket dispara su notificación a la cola', async () => {
    const { has } = await notifications();
    // Una clave por ejecución: la notificación que se busca es la de este objeto y no otra.
    const key = `pulse-pruebas/integracion-${Date.now()}.json`;
    const { id } = await runAction(ports, {
      action: 's3-put',
      target: 'arn:aws:s3:::demo-receipts',
      key,
      body: '{"prueba":"pulse"}',
      contentType: 'application/json',
    });
    expect(id).not.toBe('');
    expect(await eventually(() => has((m) => m.body.includes(key)))).toBe(true);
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
