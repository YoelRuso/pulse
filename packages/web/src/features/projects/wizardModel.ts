// Lógica pura del asistente de configuración: pasa el análisis del proyecto (y lo guardado antes,
// si lo hay) a un borrador que el usuario revisa, y el borrador a un `pulse.config.json`. Sin
// React, para probarla sola.
import type {
  EdgeProposal,
  Evidence,
  ExtraEdge,
  ExtraNode,
  ProjectAnalysis,
  ProjectConfig,
} from '@pulse/shared';

export interface ServiceDraft {
  id: string;
  include: boolean;
  label: string;
  kind: 'container' | 'app';
  tech: string;
  /** Lo que escribe el usuario: puede estar vacío o mal; `buildConfig` lo ignora entonces. */
  port: string;
  healthPath: string;
  group: string;
  external: boolean;
  evidence: Evidence[];
}

export interface EdgeDraft {
  key: string;
  source: string;
  target: string;
  /** `saved`: viene de la configuración guardada y el análisis no la ha encontrado. */
  via: EdgeProposal['via'] | 'saved';
  include: boolean;
  evidence: Evidence[];
}

export interface WizardDraft {
  endpoint: string;
  region: string;
  endpointEvidence: Evidence[];
  regionEvidence: Evidence[];
  services: ServiceDraft[];
  edges: EdgeDraft[];
}

const edgeKey = (source: string, target: string) => `${source}\u0000${target}`;

/** Separa una URL de salud local en puerto y ruta: `http://localhost:8081/actuator/health`. */
export function splitHealth(url: string | undefined): { port: string; healthPath: string } {
  if (!url) return { port: '', healthPath: '' };
  try {
    const u = new URL(url);
    return { port: u.port, healthPath: `${u.pathname}${u.search}` };
  } catch {
    return { port: '', healthPath: '' };
  }
}

/**
 * El borrador inicial. Sin configuración previa se marca lo que propone el análisis; con ella, lo
 * que ya estaba guardado, con sus valores, y lo nuevo queda sin marcar.
 */
export function initialDraft(
  analysis: ProjectAnalysis,
  previous: ProjectConfig | null,
): WizardDraft {
  const savedNodes = new Map((previous?.extraNodes ?? []).map((n) => [n.id, n]));
  const savedEdges = new Set((previous?.extraEdges ?? []).map((e) => edgeKey(e.source, e.target)));
  const hasPrevious = previous !== null;

  const services: ServiceDraft[] = analysis.services.map((s) => {
    const saved = savedNodes.get(s.id);
    const fromSaved = saved ? splitHealth(saved.health) : null;
    return {
      id: s.id,
      include: hasPrevious ? saved !== undefined : s.suggested,
      label: saved?.label ?? s.label,
      kind: saved?.kind ?? s.kind,
      tech: s.tech,
      port: fromSaved?.port || (s.port === null ? '' : String(s.port)),
      healthPath: fromSaved?.healthPath || (s.healthPath ?? ''),
      group: saved?.group ?? s.group ?? '',
      external: s.external,
      evidence: s.evidence,
    };
  });
  // Lo guardado que el análisis ya no encuentra se mantiene, marcado.
  for (const node of savedNodes.values()) {
    if (services.some((s) => s.id === node.id)) continue;
    services.push({
      id: node.id,
      include: true,
      label: node.label ?? node.id,
      kind: node.kind ?? 'container',
      tech: 'Guardado',
      ...splitHealth(node.health),
      group: node.group ?? '',
      external: false,
      evidence: [],
    });
  }

  const edges: EdgeDraft[] = analysis.edges.map((e) => ({
    key: edgeKey(e.source, e.target),
    source: e.source,
    target: e.target,
    via: e.via,
    include: hasPrevious ? savedEdges.has(edgeKey(e.source, e.target)) : true,
    evidence: e.evidence,
  }));
  for (const e of previous?.extraEdges ?? []) {
    const key = edgeKey(e.source, e.target);
    if (edges.some((d) => d.key === key)) continue;
    edges.push({
      key,
      source: e.source,
      target: e.target,
      via: 'saved',
      include: true,
      evidence: [],
    });
  }

  return {
    endpoint: previous?.endpoint ?? analysis.endpoint?.value ?? '',
    region: previous?.region ?? analysis.region?.value ?? '',
    endpointEvidence: analysis.endpoint?.evidence ?? [],
    regionEvidence: analysis.region?.evidence ?? [],
    services,
    edges,
  };
}

/**
 * Una conexión solo cuenta si sus extremos existen: un servicio desmarcado se lleva sus
 * conexiones. Los extremos que no son servicios son recursos de LocalStack (colas, tópicos).
 */
export function edgeAvailable(draft: WizardDraft, edge: EdgeDraft): boolean {
  const byId = new Map(draft.services.map((s) => [s.id, s]));
  return [edge.source, edge.target].every((end) => byId.get(end)?.include ?? true);
}

const validPort = (port: string) => {
  const n = Number(port.trim());
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
};

/** La URL de salud del servicio, solo si hay puerto y ruta. Siempre local (ADR 0013). */
export function healthUrl(service: Pick<ServiceDraft, 'port' | 'healthPath'>): string | undefined {
  const port = validPort(service.port);
  const route = service.healthPath.trim();
  if (port === null || route === '') return undefined;
  return `http://localhost:${port}${route.startsWith('/') ? route : `/${route}`}`;
}

/**
 * Por qué no se va a comprobar la salud de un servicio que tiene ruta para ello. Sin este aviso, el
 * servicio se guardaría sin URL y nadie sabría por qué.
 */
export function healthProblem(
  service: Pick<ServiceDraft, 'include' | 'port' | 'healthPath'>,
): string | null {
  if (!service.include || service.healthPath.trim() === '' || healthUrl(service)) return null;
  return service.port.trim() === ''
    ? 'Falta el puerto para comprobar la salud.'
    : 'El puerto no es válido: no se comprobará la salud.';
}

/**
 * El `pulse.config.json` del borrador. Lo que el asistente no edita (nombre, `include`, dominios,
 * correlación) se conserva de la configuración previa.
 */
export function buildConfig(draft: WizardDraft, previous: ProjectConfig | null): ProjectConfig {
  const {
    endpoint: _e,
    region: _r,
    extraNodes: _n,
    extraEdges: _x,
    ...kept
  } = previous ?? ({} as ProjectConfig);
  const config: ProjectConfig = { ...kept };
  if (draft.endpoint.trim()) config.endpoint = draft.endpoint.trim();
  if (draft.region.trim()) config.region = draft.region.trim();

  const nodes: ExtraNode[] = draft.services
    .filter((s) => s.include)
    .map((s) => {
      const node: ExtraNode = { id: s.id };
      if (s.kind === 'app') node.kind = 'app';
      const label = s.label.trim();
      if (label && label !== s.id) node.label = label;
      const health = healthUrl(s);
      if (health) node.health = health;
      if (s.group.trim()) node.group = s.group.trim();
      return node;
    });
  if (nodes.length > 0) config.extraNodes = nodes;

  const edges: ExtraEdge[] = draft.edges
    .filter((e) => e.include && edgeAvailable(draft, e))
    .map((e) => ({ source: e.source, target: e.target }));
  if (edges.length > 0) config.extraEdges = edges;
  return config;
}
