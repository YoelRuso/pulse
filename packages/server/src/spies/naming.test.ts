import { describe, expect, it } from 'vitest';
import { isSpyName, SPY_PREFIX, spyName, spyQueuePolicy } from './naming.js';

const arn = (region: string, account: string, resource: string) =>
  `arn:aws:sns:${region}:${account}:${resource}`;

describe('spyName', () => {
  it('tiene la forma pulse-spy-<kind>-<nombre>-<hash de 8 hex>', () => {
    const name = spyName('sns', arn('eu-south-2', '123456789012', 'pedidos'));
    expect(name).toMatch(/^pulse-spy-sns-pedidos-[0-9a-f]{8}$/);
    expect(spyName('events', 'arn:aws:events:eu-south-2:123456789012:event-bus/pedidos')).toMatch(
      /^pulse-spy-events-pedidos-[0-9a-f]{8}$/,
    );
  });

  it('sanea los caracteres raros y respeta los 64 caracteres con nombres largos', () => {
    const long = `${'a'.repeat(200)}.fifo ñandú/€`;
    for (const kind of ['sns', 'events'] as const) {
      const name = spyName(kind, arn('us-east-1', '000000000000', long));
      expect(name.length).toBeLessThanOrEqual(64);
      expect(name).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(name.startsWith(`${SPY_PREFIX}${kind}-`)).toBe(true);
    }
    expect(spyName('sns', arn('us-east-1', '000000000000', 'avisos.fifo'))).toMatch(
      /^pulse-spy-sns-avisos_fifo-/,
    );
  });

  it('es estable: el mismo ARN da siempre el mismo nombre', () => {
    const a = arn('eu-south-2', '123456789012', 'pedidos');
    expect(spyName('sns', a)).toBe(spyName('sns', a));
  });

  it('distingue ARN distintos con el mismo nombre', () => {
    const a = spyName('sns', arn('eu-south-2', '123456789012', 'pedidos'));
    const b = spyName('sns', arn('us-east-1', '123456789012', 'pedidos'));
    const c = spyName('sns', arn('eu-south-2', '999999999999', 'pedidos'));
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe('isSpyName', () => {
  const name = spyName('sns', arn('eu-south-2', '123456789012', 'pedidos'));

  it('reconoce el nombre, el ARN de la cola y su URL', () => {
    expect(isSpyName(name)).toBe(true);
    expect(isSpyName(`arn:aws:sqs:eu-south-2:123456789012:${name}`)).toBe(true);
    expect(isSpyName(`http://localhost:4566/123456789012/${name}`)).toBe(true);
  });

  it('reconoce el ARN de una regla, con y sin bus', () => {
    expect(isSpyName(`arn:aws:events:eu-south-2:123456789012:rule/${name}`)).toBe(true);
    expect(isSpyName(`arn:aws:events:eu-south-2:123456789012:rule/pedidos/${name}`)).toBe(true);
  });

  it('rechaza lo que no es de Pulse', () => {
    expect(isSpyName('pedidos')).toBe(false);
    expect(isSpyName('arn:aws:sqs:eu-south-2:123456789012:pedidos')).toBe(false);
    expect(isSpyName(`arn:aws:sqs:eu-south-2:123456789012:cola-${SPY_PREFIX}x`)).toBe(false);
    expect(isSpyName(`http://localhost:4566/${SPY_PREFIX}carpeta/pedidos`)).toBe(false);
  });
});

describe('spyQueuePolicy', () => {
  it('permite SendMessage solo al servicio y solo desde el origen indicado', () => {
    const queue = 'arn:aws:sqs:eu-south-2:123456789012:pulse-spy-sns-x-00000000';
    const source = arn('eu-south-2', '123456789012', 'pedidos');
    expect(JSON.parse(spyQueuePolicy(queue, source, 'sns.amazonaws.com'))).toEqual({
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'PulseSpy',
          Effect: 'Allow',
          Principal: { Service: 'sns.amazonaws.com' },
          Action: 'sqs:SendMessage',
          Resource: queue,
          Condition: { ArnEquals: { 'aws:SourceArn': source } },
        },
      ],
    });
  });
});
