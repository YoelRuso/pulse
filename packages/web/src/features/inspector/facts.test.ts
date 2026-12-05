import { describe, expect, it } from 'vitest';
import { resourceFacts } from './facts.js';

const stats = { received: 3, sent: 2, errors: 1, queued: 1 };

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
});
