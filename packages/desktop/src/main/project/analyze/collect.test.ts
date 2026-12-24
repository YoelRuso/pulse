import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ProjectAccess } from '../access.js';
import { ANALYZE_LIMITS, collectProject } from './collect.js';

let root: string;

const put = async (rel: string, content: string) => {
  await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await writeFile(path.join(root, rel), content);
};

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'pulse-analyze-'));
  await put('package.json', '{"name":"raiz"}');
  await put('api/src/main/resources/application.properties', 'server.port=8080\n');
  await put('api/src/main/java/App.java', 'class App {}');
  await put('.env', 'TOKEN=secreto\n');
  await put('api/application.properties.env', 'x');
  await put('node_modules/dep/package.json', '{"name":"dep"}');
  await put('.git/config', '[core]');
  await put('api/target/classes/application.properties', 'server.port=1');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it('lee solo los ficheros de configuración, sin dependencias, compilados ni secretos', async () => {
  const files = await collectProject(await ProjectAccess.open(root));
  expect([...files.texts.keys()].sort()).toEqual([
    'api/src/main/resources/application.properties',
    'package.json',
  ]);
  expect(files.paths).toContain('api/src/main/java/App.java');
  expect(files.paths.some((p) => p.startsWith('node_modules/') || p.startsWith('.git/'))).toBe(
    false,
  );
  expect(files.paths.some((p) => p.includes('target/'))).toBe(false);
  expect([...files.texts.values()].join()).not.toContain('secreto');
  expect(files.truncated).toBe(false);
});

it('se para en los límites y lo dice', async () => {
  const files = await collectProject(await ProjectAccess.open(root), {
    maxDepth: 1,
    maxDirs: 100,
    maxPaths: 100,
    maxReads: 100,
    maxDocs: 100,
  });
  expect(files.truncated).toBe(true);
  expect(files.texts.has('api/src/main/resources/application.properties')).toBe(false);
});

it('de la documentación guarda la que habla de puertos, y solo si hay servicios Spring', async () => {
  await put('docs/arrancar.md', '--server.port=8085');
  await put('docs/otra.md', 'nada');
  const docs = async (limits = ANALYZE_LIMITS) => {
    const files = await collectProject(await ProjectAccess.open(root), limits);
    return { pages: [...files.docs.keys()], truncated: files.truncated };
  };
  expect(await docs()).toEqual({ pages: [], truncated: false });

  await put('api/pom.xml', '<artifactId>spring-boot-starter-parent</artifactId>');
  expect(await docs()).toEqual({ pages: ['docs/arrancar.md'], truncated: false });
  // Su límite va aparte del de la configuración, y si se pasa se dice.
  expect((await docs({ ...ANALYZE_LIMITS, maxDocs: 1 })).truncated).toBe(true);
});
