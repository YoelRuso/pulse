import { describe, expect, it } from 'vitest';
import { translatePeek } from './peek.js';

const NOW = new Date('2026-12-07T12:00:00.000Z');

describe('translatePeek', () => {
  it('lee los atributos, también cuando LocalStack da uno solo como objeto', () => {
    const out = translatePeek(
      [
        {
          queue: 'dlq',
          messages: [
            {
              MessageId: 'm1',
              Body: '{}',
              Attribute: [
                { Name: 'SentTimestamp', Value: '1796660743096' },
                { Name: 'ApproximateReceiveCount', Value: '3' },
                { Name: 'DeadLetterQueueSourceArn', Value: 'arn:aws:sqs:us-east-1:0:q' },
              ],
            },
            { MessageId: 'm2', Body: 'x', Attribute: { Name: 'SentTimestamp', Value: 'nada' } },
          ],
        },
      ],
      NOW,
    );
    expect(out).toEqual([
      {
        queue: 'dlq',
        messageId: 'm1',
        body: '{}',
        sentAt: new Date(1796660743096).toISOString(),
        receiveCount: 3,
        deadLetterSource: 'arn:aws:sqs:us-east-1:0:q',
      },
      // Lo que no se entiende no se inventa: hora de la lectura y ninguna recepción.
      { queue: 'dlq', messageId: 'm2', body: 'x', sentAt: NOW.toISOString(), receiveCount: 0 },
    ]);
  });
});
