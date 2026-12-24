// Recorre la carpeta del proyecto para el análisis, solo leyendo y siempre a través de
// `ProjectAccess` (nada sale de la carpeta elegida, los `.env` llegan enmascarados y las claves no
// se leen). Se salta lo que no es código del proyecto (dependencias, compilados) y para en unos
// límites, para no tardar en un repositorio grande.
import type { ProjectAccess } from '../access.js';
import type { ProjectFiles } from './detect.js';
import { MENTIONS_PORT } from './docPorts.js';

/** Carpetas que no son código del proyecto. Las que empiezan por punto, tampoco. */
const SKIP_DIRS = new Set([
  'node_modules',
  'target',
  'build',
  'dist',
  'out',
  'bin',
  'obj',
  'coverage',
  'vendor',
  'venv',
  '__pycache__',
  'release',
  'tmp',
  'temp',
]);

const BUILD_FILE = /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/;

/** Los ficheros que miran los detectores (`detect.ts`). */
const INTERESTING = [
  /^pom\.xml$/,
  /^build\.gradle(\.kts)?$/,
  /^package\.json$/,
  /^application(-[a-z0-9]+)?\.(properties|ya?ml)$/i,
  /^(docker-)?compose(\.[a-z0-9-]+)?\.ya?ml$/i,
  /^vite\.config\.[cm]?[jt]s$/,
  /\.tf$/,
];

/**
 * La documentación tiene su propio límite, para que un repositorio con muchos `.md` no deje sin leer
 * la configuración.
 */
export const ANALYZE_LIMITS = {
  maxDepth: 20,
  maxDirs: 3000,
  maxPaths: 20000,
  maxReads: 400,
  maxDocs: 200,
};

export async function collectProject(
  access: ProjectAccess,
  limits = ANALYZE_LIMITS,
): Promise<ProjectFiles> {
  const paths: string[] = [];
  const texts = new Map<string, string>();
  let truncated = false;
  let dirs = 0;
  const queue: { dir: string; depth: number }[] = [{ dir: '', depth: 0 }];

  while (queue.length > 0) {
    const { dir, depth } = queue.shift()!;
    if (++dirs > limits.maxDirs) {
      truncated = true;
      break;
    }
    let listing;
    try {
      listing = await access.list(dir);
    } catch {
      continue;
    }
    if (listing.truncated) truncated = true;
    for (const entry of listing.entries) {
      if (entry.type === 'dir') {
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name.toLowerCase())) continue;
        if (depth + 1 > limits.maxDepth) truncated = true;
        else queue.push({ dir: entry.path, depth: depth + 1 });
        continue;
      }
      if (paths.length >= limits.maxPaths) {
        truncated = true;
        continue;
      }
      paths.push(entry.path);
      if (!INTERESTING.some((re) => re.test(entry.name))) continue;
      if (texts.size >= limits.maxReads) {
        truncated = true;
        continue;
      }
      try {
        const content = await access.read(entry.path);
        if (content.kind === 'text' && !content.masked) texts.set(entry.path, content.content);
      } catch {
        // Sin permiso o desaparecido entre medias: se sigue con lo demás.
      }
    }
  }

  // La documentación solo se mira si hay servicios Spring: es de los que se saca el puerto. Se
  // guarda la que habla de él, y el resto se descarta.
  const docs = new Map<string, string>();
  if ([...texts].some(([p, text]) => BUILD_FILE.test(p) && text.includes('spring-boot'))) {
    const pages = paths.filter((p) => /\.md$/i.test(p));
    if (pages.length > limits.maxDocs) truncated = true;
    for (const page of pages.slice(0, limits.maxDocs)) {
      try {
        const content = await access.read(page);
        if (content.kind === 'text' && !content.masked && MENTIONS_PORT.test(content.content))
          docs.set(page, content.content);
      } catch {
        // Como arriba: se sigue con lo demás.
      }
    }
  }
  return { name: access.name, paths, texts, docs, truncated };
}
