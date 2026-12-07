import { describe, expect, it } from 'vitest';
import { Connection } from './connection.js';

describe('Connection', () => {
  it('acepta un endpoint http y una región', () => {
    const c = { endpoint: 'http://localhost:4566', region: 'eu-south-2' };
    expect(Connection.parse(c)).toEqual(c);
  });

  it.each(['ftp://localhost:4566', 'localhost:4566', 'javascript:alert(1)'])(
    'rechaza el endpoint %j',
    (endpoint) => {
      expect(Connection.safeParse({ endpoint, region: 'us-east-1' }).success).toBe(false);
    },
  );

  it.each(['', 'US-EAST-1', 'us-east', 'europa'])('rechaza la región %j', (region) => {
    expect(Connection.safeParse({ endpoint: 'http://localhost:4566', region }).success).toBe(false);
  });
});
