// Cuerpos de mensaje como los que entrega LocalStack, para las pruebas del recorrido en vivo.

export const TOPIC = 'arn:aws:sns:eu-south-2:123456789012:pedidos';

export const snsBody = (message: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    Type: 'Notification',
    MessageId: 'sns-1',
    TopicArn: TOPIC,
    Message: message,
    Timestamp: '2026-12-07T10:00:00.000Z',
    ...extra,
  });

export const eventBody = (detail: unknown) => ({
  version: '0',
  id: 'ev-1',
  'detail-type': 'PedidoCreado',
  source: 'demo.orders',
  time: '2026-12-07T09:59:59.000Z',
  detail,
});
