import { describe, expect, it } from 'vitest';
import { resourceFacts } from './facts.js';

const stats = { received: 3, sent: 2, errors: 1, queued: 1, inFlight: 2, delayed: 0 };

describe('resourceFacts', () => {
  it('en una cola muestra los mensajes visibles', () => {
    expect(resourceFacts('queue', stats)[0]).toEqual({ label: 'Mensajes visibles', value: '1' });
  });

  it('en una Lambda cuenta invocaciones y errores', () => {
    expect(resourceFacts('lambda', stats)).toEqual([
      { label: 'Invocaciones', value: '3' },
      { label: 'Errores', value: '1' },
    ]);
  });

  it('en el resto suma lo recibido y lo enviado', () => {
    expect(resourceFacts('topic', stats)).toEqual([{ label: 'Mensajes', value: '5' }]);
  });

  it('en vivo, una cola enseña lo que dice SQS y el resto aún no tiene contadores', () => {
    expect(resourceFacts('queue', stats, 'live')).toEqual([
      { label: 'Mensajes visibles', value: '1' },
      { label: 'En proceso', value: '2' },
      { label: 'Con retraso', value: '0' },
    ]);
    expect(resourceFacts('lambda', stats, 'live')).toEqual([]);
  });
});
