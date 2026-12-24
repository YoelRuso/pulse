// Análisis de un proyecto: de sus ficheros (ya leídos por `collect.ts`) saca los servicios
// propios, sus puertos y su salud, a quién llaman, en qué tópicos publican y de qué colas
// consumen, y la conexión con LocalStack. Puro: recibe textos y devuelve propuestas con su prueba
// (fichero y línea), para que el usuario decida en el asistente. Es heurístico: lo que no se puede
// saber se deja sin rellenar, nunca se inventa.
import type { EdgeProposal, Evidence, ProjectAnalysis, ServiceProposal } from '@pulse/shared';
import { docPorts } from './docPorts.js';
import {
  parseProperties,
  parseYaml,
  placeholderNames,
  resolveDefaults,
  type Prop,
} from './props.js';

export interface ProjectFiles {
  /** Nombre de la carpeta del proyecto. */
  name: string;
  /** Todas las rutas vistas (relativas, con `/`), aunque no se hayan leído. */
  paths: readonly string[];
  /** Los ficheros que interesan, ya leídos. */
  texts: ReadonlyMap<string, string>;
  /** La documentación que habla de puertos (`docPorts.ts`). */
  docs: ReadonlyMap<string, string>;
  /** El recorrido se cortó por los límites. */
  truncated: boolean;
}

/** Puerto de LocalStack: una URL con él es un endpoint de AWS, no un servicio. */
const LOCALSTACK_PORT = 4566;

const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);

/** Id válido para `extraNodes` a partir de un nombre cualquiera. */
export function toId(name: string): string {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return id || 'servicio';
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const proof = (file: string, prop: { line: number; text: string }): Evidence => ({
  file,
  line: prop.line,
  text: prop.text,
});

/** La línea de un texto que contiene algo, como prueba. */
function lineOf(file: string, content: string, needle: RegExp | string): Evidence {
  const lines = content.split(/\r?\n/);
  const index = lines.findIndex((l) =>
    typeof needle === 'string' ? l.includes(needle) : needle.test(l),
  );
  const text = (lines[index] ?? '').trim();
  return index < 0
    ? { file, text: '' }
    : { file, line: index + 1, text: text.length > 200 ? `${text.slice(0, 197)}...` : text };
}

/** Lo que se sabe de un servicio mientras se analiza. */
interface Draft extends ServiceProposal {
  /** Nombres por los que otros lo pueden llamar (carpeta, nombre de la app, paquete…). */
  aliases: Set<string>;
  /** Su configuración, para buscar conexiones. */
  props: { file: string; props: Prop[] }[];
  /** Su carpeta, si es un servicio Spring: la documentación dice con ella de quién es un puerto. */
  springDir?: string;
}

/** Palabras que no identifican a un servicio en una clave como `urbanmove.availability.base-url`. */
const NOISE = new Set([
  'base',
  'url',
  'uri',
  'urls',
  'host',
  'http',
  'https',
  'client',
  'clients',
  'api',
  'service',
  'services',
  'endpoint',
  'server',
  'remote',
  'base-url',
  'baseurl',
  'address',
  'addr',
  'app',
]);

const tokensOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !NOISE.has(t));

/** Coincidencia sencilla de nombres, tolerando el plural (`reservation` / `reservations`). */
const same = (a: string, b: string) => a === b || a.replace(/e?s$/, '') === b.replace(/e?s$/, '');

// ── Spring Boot ─────────────────────────────────────────────────────────────────────────────

const SPRING_CONFIG = /^application(-[a-z0-9]+)?\.(properties|ya?ml)$/i;

function propsOf(file: string, content: string): Prop[] {
  return file.endsWith('.properties') ? parseProperties(content) : parseYaml(content);
}

function springServices(files: ProjectFiles): Draft[] {
  const builds = [...files.texts].filter(
    ([p, text]) =>
      /^(pom\.xml|build\.gradle(\.kts)?)$/.test(basename(p)) && text.includes('spring-boot'),
  );
  // Un proyecto Maven con módulos: el padre también menciona spring-boot. Solo cuentan los que
  // tienen código propio debajo.
  return builds.flatMap(([buildFile, build]): Draft[] => {
    const dir = dirname(buildFile);
    const prefix = dir ? `${dir}/src/main/` : 'src/main/';
    const hasCode = files.paths.some((p) => p.startsWith(prefix));
    if (!hasCode) return [];
    const resources = `${dir ? `${dir}/` : ''}src/main/resources/`;
    const configs = [...files.texts]
      .filter(([p]) => p.startsWith(resources) && SPRING_CONFIG.test(basename(p)))
      // La base primero: los perfiles solo completan.
      .sort(([a], [b]) => basename(a).length - basename(b).length)
      .map(([file, content]) => ({ file, props: propsOf(file, content) }));
    const find = (key: string) => {
      for (const c of configs) {
        const prop = c.props.find((p) => p.key === key);
        if (prop) return { file: c.file, prop };
      }
      return null;
    };

    const folder = basename(dir) || files.name;
    const id = toId(folder);
    const appName = find('spring.application.name');
    const label = resolveDefaults(appName?.prop.value ?? '') || folder;
    const evidence: Evidence[] = [lineOf(buildFile, build, 'spring-boot')];
    if (appName) evidence.push(proof(appName.file, appName.prop));

    let port: number | null = null;
    const serverPort = find('server.port');
    const portValue = serverPort ? Number(resolveDefaults(serverPort.prop.value)) : NaN;
    if (serverPort && Number.isInteger(portValue) && portValue > 0) {
      port = portValue;
      evidence.push(proof(serverPort.file, serverPort.prop));
    }

    let healthPath: string | null = null;
    if (build.includes('spring-boot-starter-actuator')) {
      const valueOf = (key: string) => resolveDefaults(find(key)?.prop.value ?? '') || '';
      const base = valueOf('management.endpoints.web.base-path') || '/actuator';
      // El actuator puede ir en un puerto propio: la salud está ahí, y sin la ruta de la aplicación.
      // Solo el de la configuración base: el de un perfil (producción…) no es el de este equipo.
      const found = find('management.server.port');
      const own = found && /^application\./i.test(basename(found.file)) ? found : null;
      const ownPort = own ? Number(resolveDefaults(own.prop.value) || NaN) : NaN;
      const valid = Number.isInteger(ownPort) && ownPort > 0;
      const separate = valid && ownPort !== (port ?? 8080);
      if (own && valid) {
        port = ownPort;
        evidence.push(proof(own.file, own.prop));
      }
      const context = valueOf(
        separate ? 'management.server.base-path' : 'server.servlet.context-path',
      );
      // Con -1 no se publica por HTTP.
      if (ownPort !== -1)
        healthPath = `${context.replace(/\/$/, '')}${base}/health`.replace(/\/{2,}/g, '/');
      evidence.push(lineOf(buildFile, build, 'spring-boot-starter-actuator'));
    }

    const aliases = new Set([folder, label, id].map((a) => a.toLowerCase()));
    // El nombre del módulo en Maven, sin lo que hay dentro de <parent> ni de las dependencias.
    const own = build
      .replace(/<parent>[\s\S]*?<\/parent>/, '')
      .replace(/<dependencies>[\s\S]*<\/dependencies>/, '');
    const artifact = /<artifactId>([^<]+)<\/artifactId>/.exec(own)?.[1];
    if (artifact) aliases.add(artifact.toLowerCase());
    // El paquete de la clase principal (`com/urbanmove/availability/…Application.java`).
    for (const p of files.paths) {
      const m = new RegExp(
        `^${escapeRegExp(dir ? `${dir}/` : '')}src/main/(?:java|kotlin)/(.+)/[A-Za-z0-9_]*Application\\.(?:java|kt)$`,
      ).exec(p);
      if (m) aliases.add(m[1]!.split('/').at(-1)!.toLowerCase());
    }

    return [
      {
        id,
        label: capitalize(label),
        kind: 'container',
        tech: 'Spring Boot',
        port,
        healthPath,
        group: id,
        external: false,
        suggested: true,
        evidence,
        aliases,
        props: configs,
        springDir: dir,
      },
    ];
  });
}

// ── Node ────────────────────────────────────────────────────────────────────────────────────

const FRONTENDS: [dep: string, tech: string, defaultPort: number | null][] = [
  ['next', 'Next.js', 3000],
  ['@angular/core', 'Angular', 4200],
  ['vite', 'Vite', 5173],
  ['react-scripts', 'React', 3000],
];
const UI_LIBS: [dep: string, tech: string][] = [
  ['react', 'React'],
  ['vue', 'Vue'],
  ['svelte', 'Svelte'],
  ['solid-js', 'Solid'],
];
const BACKENDS: [dep: string, tech: string][] = [
  ['@nestjs/core', 'NestJS'],
  ['fastify', 'Fastify'],
  ['express', 'Express'],
  ['koa', 'Koa'],
  ['hono', 'Hono'],
];

function nodeServices(files: ProjectFiles): Draft[] {
  return [...files.texts].flatMap(([file, content]): Draft[] => {
    if (basename(file) !== 'package.json') return [];
    let pkg: {
      name?: unknown;
      dependencies?: unknown;
      devDependencies?: unknown;
      scripts?: unknown;
      workspaces?: unknown;
    };
    try {
      pkg = JSON.parse(content) as typeof pkg;
    } catch {
      return [];
    }
    const deps = {
      ...(typeof pkg.dependencies === 'object' ? pkg.dependencies : {}),
      ...(typeof pkg.devDependencies === 'object' ? pkg.devDependencies : {}),
    } as Record<string, unknown>;
    const has = (d: string) => d in deps;
    const frontend = FRONTENDS.find(([d]) => has(d));
    const ui = UI_LIBS.find(([d]) => has(d));
    const backend = BACKENDS.find(([d]) => has(d));
    // La raíz de un monorepo no es un servicio.
    if (pkg.workspaces || (!frontend && !ui && !backend)) return [];

    const dir = dirname(file);
    const folder = basename(dir) || files.name;
    const name = typeof pkg.name === 'string' ? pkg.name.replace(/^@[^/]+\//, '') : folder;
    const id = toId(folder);
    const evidence: Evidence[] = [];
    const isApp = Boolean(frontend || ui) && !backend;
    const tech = isApp
      ? [ui?.[1], frontend && frontend[1] !== ui?.[1] ? `(${frontend[1]})` : null]
          .filter(Boolean)
          .join(' ') || 'Web'
      : backend![1];
    const marker = isApp ? (ui?.[0] ?? frontend![0]) : backend![0];
    evidence.push(lineOf(file, content, `"${marker}"`));

    // Puerto: el de la configuración de Vite o el de los scripts; si no, el de la herramienta.
    let port: number | null = null;
    const viteConfig = [...files.texts].find(
      ([p]) => dirname(p) === dir && /^vite\.config\.[cm]?[jt]s$/.test(basename(p)),
    );
    const vitePort = viteConfig && /\bport\s*:\s*(\d{2,5})/.exec(viteConfig[1]);
    const scriptPort = /--port[= ](\d{2,5})|-p (\d{2,5})|PORT=(\d{2,5})/.exec(
      JSON.stringify(pkg.scripts ?? {}),
    );
    if (viteConfig && vitePort) {
      port = Number(vitePort[1]);
      evidence.push(lineOf(viteConfig[0], viteConfig[1], /\bport\s*:/));
    } else if (scriptPort) {
      port = Number(scriptPort[1] ?? scriptPort[2] ?? scriptPort[3]);
      evidence.push(lineOf(file, content, scriptPort[0]));
    } else if (isApp && frontend?.[2]) {
      port = frontend[2];
    }

    return [
      {
        id,
        label: capitalize(name),
        kind: isApp ? 'app' : 'container',
        tech,
        port,
        // Una web responde en su raíz; de un backend no se sabe la ruta de salud.
        healthPath: isApp ? '/' : null,
        group: null,
        external: false,
        suggested: true,
        evidence,
        aliases: new Set([folder, name, id].map((a) => a.toLowerCase())),
        props: [],
      },
    ];
  });
}

// ── docker compose ──────────────────────────────────────────────────────────────────────────

interface ComposeService {
  name: string;
  file: string;
  image: string | null;
  build: boolean;
  /** Puerto de este equipo → puerto del contenedor, con su línea. */
  ports: { host: number; container: number; evidence: Evidence }[];
  evidence: Evidence;
}

const COMPOSE = /^(docker-)?compose(\.[a-z0-9-]+)?\.ya?ml$/i;

/** Lee los servicios de un compose: nombre, imagen, si se construye y sus puertos. */
export function composeServices(file: string, content: string): ComposeService[] {
  const out: ComposeService[] = [];
  let inServices = false;
  let current: ComposeService | null = null;
  let serviceIndent = -1;
  let inPorts = false;
  content.split(/\r?\n/).forEach((raw, i) => {
    if (/^\s*(#|$)/.test(raw)) return;
    const indent = raw.length - raw.trimStart().length;
    const line = raw.trim();
    if (indent === 0) {
      inServices = line === 'services:';
      current = null;
      return;
    }
    if (!inServices) return;
    if (serviceIndent < 0) serviceIndent = indent;
    if (indent === serviceIndent && /^[A-Za-z0-9._-]+:$/.test(line)) {
      current = {
        name: line.slice(0, -1),
        file,
        image: null,
        build: false,
        ports: [],
        evidence: { file, line: i + 1, text: line.slice(0, 200) },
      };
      out.push(current);
      inPorts = false;
      return;
    }
    if (!current) return;
    const svc: ComposeService = current;
    if (indent === serviceIndent + 2 || !line.startsWith('-')) inPorts = false;
    const image = /^image:\s*["']?([^"'\s]+)/.exec(line);
    if (image) svc.image = image[1]!;
    if (/^build:/.test(line)) svc.build = true;
    if (/^ports:\s*$/.test(line)) {
      inPorts = true;
      return;
    }
    const mapping = /^-\s*["']?(?:[\d.]+:)?(\d{2,5}):(\d{2,5})/.exec(line);
    if (inPorts && mapping) {
      svc.ports.push({
        host: Number(mapping[1]),
        container: Number(mapping[2]),
        evidence: { file, line: i + 1, text: line.slice(0, 200) },
      });
    }
  });
  return out;
}

const DATABASES: [pattern: RegExp, tech: string][] = [
  [/postgres|postgis/, 'PostgreSQL'],
  [/mysql/, 'MySQL'],
  [/mariadb/, 'MariaDB'],
  [/mongo/, 'MongoDB'],
  [/redis|valkey/, 'Redis'],
  [/rabbitmq/, 'RabbitMQ'],
  [/kafka|redpanda/, 'Kafka'],
  [/elasticsearch|opensearch/, 'Elasticsearch'],
  [/keycloak/, 'Keycloak'],
];

// ── Análisis ────────────────────────────────────────────────────────────────────────────────

const ARN = /arn:aws:(sns|sqs|events):[^:\s]*:\d*:(?:event-bus\/)?([A-Za-z0-9_.-]+)/;
const QUEUE_KEY = /(^|[.\-_])(queue|queues|queue-?name|queue-?url|queue-?names)$/i;
const URL_VALUE = /^(https?):\/\/([A-Za-z0-9.-]+):(\d{2,5})(\/[^\s]*)?$/;

export function analyzeProject(files: ProjectFiles): ProjectAnalysis {
  const services: Draft[] = [...springServices(files), ...nodeServices(files)];
  // Dos servicios con la misma carpeta: el segundo lleva sufijo.
  const ids = new Set<string>();
  for (const s of services) {
    let id = s.id;
    for (let n = 2; ids.has(id); n++) id = `${s.id}-${n}`;
    s.id = id;
    ids.add(id);
  }
  const edges = new Map<string, EdgeProposal>();
  const addEdge = (
    source: string,
    target: string,
    via: EdgeProposal['via'],
    evidence: Evidence,
  ) => {
    const key = `${source}\u0000${target}\u0000${via}`;
    const edge = edges.get(key);
    if (edge) {
      if (edge.evidence.length < 20) edge.evidence.push(evidence);
    } else edges.set(key, { source, target, via, evidence: [evidence] });
  };
  const byAlias = (name: string) =>
    services.find((s) => [...s.aliases].some((a) => same(a, name.toLowerCase())));

  let endpoint: ProjectAnalysis['endpoint'] = null;
  let region: ProjectAnalysis['region'] = null;
  const noteRegion = (value: string, evidence: Evidence) => {
    if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(value)) return;
    if (!region) region = { value, evidence: [evidence] };
    else if (region.value === value && region.evidence.length < 20) region.evidence.push(evidence);
  };
  const noteEndpoint = (value: string, evidence: Evidence) => {
    if (!endpoint) endpoint = { value, evidence: [evidence] };
    else if (endpoint.value === value && endpoint.evidence.length < 20)
      endpoint.evidence.push(evidence);
  };

  // Compose: LocalStack da el endpoint; lo demás son servicios, o puertos de los que ya hay.
  for (const [file, content] of files.texts) {
    if (!COMPOSE.test(basename(file))) continue;
    for (const c of composeServices(file, content)) {
      const image = (c.image ?? '').toLowerCase();
      if (image.includes('localstack') || c.name.toLowerCase() === 'localstack') {
        const port = c.ports.find((p) => p.container === LOCALSTACK_PORT);
        if (port) noteEndpoint(`http://localhost:${port.host}`, port.evidence);
        continue;
      }
      const known = byAlias(c.name);
      const first = c.ports[0];
      if (known) {
        if (known.port === null && first) {
          known.port = first.host;
          known.evidence.push(first.evidence);
        }
        continue;
      }
      const db = DATABASES.find(([re]) => re.test(image));
      const draft: Draft = {
        id: toId(c.name),
        label: capitalize(c.name),
        kind: 'container',
        tech: db?.[1] ?? (c.image ? c.image.split(':')[0]!.split('/').at(-1)! : 'Docker'),
        port: first?.host ?? null,
        healthPath: null,
        group: null,
        external: false,
        // Lo que se construye desde el repo es código propio; las bases de datos, infraestructura.
        suggested: c.build || !db,
        evidence: [c.evidence, ...(first ? [first.evidence] : [])],
        aliases: new Set([c.name.toLowerCase()]),
        props: [],
      };
      let id = draft.id;
      for (let n = 2; ids.has(id); n++) id = `${draft.id}-${n}`;
      draft.id = id;
      ids.add(id);
      services.push(draft);
    }
  }

  // Terraform: región del proveedor y endpoint local de LocalStack.
  for (const [file, content] of files.texts) {
    if (!file.endsWith('.tf')) continue;
    content.split(/\r?\n/).forEach((raw, i) => {
      const text = raw.trim();
      const evidence = { file, line: i + 1, text: text.slice(0, 200) };
      const r = /^region\s*=\s*"([a-z0-9-]+)"/.exec(text);
      if (r) noteRegion(r[1]!, evidence);
      const e = /=\s*"(https?:\/\/(?:localhost|127\.0\.0\.1):\d{2,5})\/?"/.exec(text);
      if (e && /endpoint|default|localstack|sns|sqs|lambda|s3/i.test(text))
        noteEndpoint(e[1]!, evidence);
    });
  }

  // Conexiones de cada servicio, de su configuración.
  const externals = new Map<string, Draft>();
  for (const service of [...services]) {
    for (const { file, props } of service.props) {
      for (const prop of props) {
        const evidence = proof(file, prop);
        const value = resolveDefaults(prop.value);
        const key = prop.key.toLowerCase();
        if (key.endsWith('region.static') || key === 'aws.region' || key.endsWith('.region')) {
          if (value) noteRegion(value, evidence);
          continue;
        }
        if (value === null || key.includes('enabled')) continue;

        // Un ARN: publica en un tópico o en un bus; una cola por ARN, se consume.
        const arn = ARN.exec(value);
        if (arn) {
          const [, svc, name] = arn;
          if (svc === 'sqs') addEdge(name!, service.id, 'consume', evidence);
          else addEdge(service.id, name!, 'publish', evidence);
          continue;
        }

        // Una o varias colas por nombre (o por URL de cola).
        if (QUEUE_KEY.test(key) || (key.includes('sqs') && key.includes('queue'))) {
          for (const part of value.split(',')) {
            const name = part.trim().split('/').at(-1) ?? '';
            if (/^[A-Za-z0-9_-]{1,80}$/.test(name)) addEdge(name, service.id, 'consume', evidence);
          }
          continue;
        }

        // Una URL: llama a otro servicio (salvo que sea LocalStack).
        const url = URL_VALUE.exec(value);
        if (!url) continue;
        const [, , host, portText] = url;
        const port = Number(portText);
        if (port === LOCALSTACK_PORT || /aws|endpoint|localstack|s3|sqs|sns/.test(key)) {
          if (/^(localhost|127\.0\.0\.1)$/.test(host!))
            noteEndpoint(`http://localhost:${port}`, evidence);
          continue;
        }
        const local = /^(localhost|127\.0\.0\.1|host\.docker\.internal)$/.test(host!);
        const hints = [
          ...(local ? [] : [host!]),
          ...placeholderNames(prop.value).flatMap(tokensOf),
          ...tokensOf(prop.key.replace(/^[^.]+\./, '')),
        ];
        let target = hints.map(byAlias).find((s) => s && s !== service);
        if (!target && local) {
          // Nadie del repo: un servicio de fuera, con el nombre que le da la clave.
          const name = hints.find((h) => !byAlias(h)) ?? `puerto-${port}`;
          const id = toId(name);
          target = externals.get(id);
          if (!target) {
            target = {
              id: ids.has(id) ? `${id}-externo` : id,
              label: capitalize(name),
              kind: 'container',
              tech: 'Externo',
              port,
              healthPath: null,
              group: null,
              external: true,
              suggested: true,
              evidence: [evidence],
              aliases: new Set([name]),
              props: [],
            };
            ids.add(target.id);
            externals.set(id, target);
            services.push(target);
          }
        }
        if (!target) continue;
        if (local && target.port === null) {
          target.port = port;
          target.evidence.push(evidence);
        }
        addEdge(service.id, target.id, 'http', evidence);
      }
    }
  }

  // Lo último, y solo para quien sigue sin puerto: el código y la configuración mandan sobre la
  // documentación, que puede haberse quedado vieja.
  const spring = services.filter((s) => s.springDir !== undefined);
  const documented = docPorts(files.docs, new Set(spring.map((s) => s.springDir!)));
  for (const service of spring) {
    const doc = documented.get(service.springDir!);
    if (!doc || service.port !== null) continue;
    service.port = doc.port;
    service.evidence.push(doc.evidence);
  }

  return {
    name: files.name.slice(0, 80),
    endpoint,
    region,
    services: services.slice(0, 100).map(({ aliases: _a, props: _p, springDir: _d, ...s }) => ({
      ...s,
      label: s.label.slice(0, 80),
      tech: s.tech.slice(0, 60),
      evidence: s.evidence.slice(0, 20),
    })),
    edges: [...edges.values()].slice(0, 500),
    scanned: { files: files.paths.length, truncated: files.truncated },
  };
}
