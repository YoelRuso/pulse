import { describe, expect, it } from 'vitest';
import { languageFor } from './languages.js';

describe('languageFor', () => {
  it.each([
    ['app.ts', 'typescript'],
    ['App.TSX', 'tsx'],
    ['index.mjs', 'javascript'],
    ['package.json', 'json'],
    ['docker-compose.yml', 'yaml'],
    ['handler.py', 'python'],
    ['Dockerfile', 'docker'],
    ['Dockerfile.dev', 'docker'],
    ['README.md', 'markdown'],
    ['init.sh', 'shellscript'],
    ['main.tf', 'hcl'],
  ])('%s → %s', (name, lang) => {
    expect(languageFor(name)).toBe(lang);
  });

  it.each(['LICENSE', '.gitignore', 'datos.csv', 'raro.xyz'])('%s → texto plano', (name) => {
    expect(languageFor(name)).toBeNull();
  });
});
