import { describe, expect, it } from 'vitest';
import { FileContent, RelativePath } from './project.js';

describe('RelativePath', () => {
  it.each(['', 'src', 'src/app.ts', '.env', 'infra/localstack/init.sh', 'a..b/c'])(
    'acepta %j',
    (p) => {
      expect(RelativePath.safeParse(p).success).toBe(true);
    },
  );

  it.each([
    '..',
    '../secreto',
    'src/../../fuera',
    './src',
    '/etc/passwd',
    'C:/Windows',
    'c:secreto',
    '.env::$DATA',
    'src/.env:flujo',
    'src\\..\\..\\fuera',
    'src//app.ts',
    'src/',
    'a\0b',
  ])('rechaza %j', (p) => {
    expect(RelativePath.safeParse(p).success).toBe(false);
  });
});

describe('FileContent', () => {
  it('distingue los tipos de contenido', () => {
    expect(FileContent.parse({ kind: 'binary' })).toEqual({ kind: 'binary' });
    expect(FileContent.safeParse({ kind: 'text', content: 'x' }).success).toBe(false);
  });
});
