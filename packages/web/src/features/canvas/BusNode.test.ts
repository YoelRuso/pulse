import { describe, expect, it } from 'vitest';
import { fitTopics } from './BusNode.js';

describe('fitTopics', () => {
  const topics = ['reservas-events', 'viajes-events', 'pagos-events'].map((label) => ({ label }));

  it('si caben todos, no sobra ninguno', () => {
    expect(fitTopics(topics, 1000)).toEqual({ shown: topics, rest: [] });
  });

  it('los que no caben enteros se cuentan aparte, dejando sitio para el «+N»', () => {
    const { shown, rest } = fitTopics(topics, 300);
    expect(shown).toHaveLength(1);
    expect(rest).toHaveLength(2);
  });

  it('sin sitio no enseña ninguno', () => {
    expect(fitTopics(topics, 0).shown).toEqual([]);
  });
});
