import { describe, expect, it } from 'vitest';
import { translateQueueStats } from './queueStats.js';

const ARN = 'arn:aws:sqs:eu-south-2:123456789012:pedidos';

describe('translateQueueStats', () => {
  it('lee los contadores de cada cola por su ARN', () => {
    expect(
      translateQueueStats([
        {
          url: 'http://localhost:4566/123456789012/pedidos',
          attributes: {
            QueueArn: ARN,
            ApproximateNumberOfMessages: '4',
            ApproximateNumberOfMessagesNotVisible: '1',
            ApproximateNumberOfMessagesDelayed: '0',
          },
        },
      ]),
    ).toEqual({ [ARN]: { visible: 4, inFlight: 1, delayed: 0 } });
  });

  it('sin ARN usa la URL, y un valor que no se entiende cuenta como 0', () => {
    const url = 'http://localhost:4566/123456789012/suelta';
    expect(
      translateQueueStats([{ url, attributes: { ApproximateNumberOfMessages: 'muchos' } }]),
    ).toEqual({ [url]: { visible: 0, inFlight: 0, delayed: 0 } });
  });

  it('no cuenta las colas espía de Pulse', () => {
    const url = 'http://localhost:4566/123456789012/pulse-spy-sns-pedidos-0a1b2c3d';
    expect(
      translateQueueStats([{ url, attributes: { ApproximateNumberOfMessages: '2' } }]),
    ).toEqual({});
  });
});
