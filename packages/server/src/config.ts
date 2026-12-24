// Configuración del backend, leída solo de variables de entorno.
import { z } from 'zod';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'localstack']);

/**
 * Principio 2 de docs/design.md: solo local, nunca contra AWS real. Devuelve el origen del endpoint
 * (sin ruta ni usuario) o lanza un error que se puede enseñar a quien lo escribió.
 */
export function parseLocalEndpoint(value: string): string {
  return localUrl(value, 'El endpoint', 'un LocalStack local').origin;
}

/**
 * Lo mismo para una URL completa, con su ruta: la de salud de un servicio propio (ADR 0013). Sin
 * el fragmento, que no viaja.
 */
export function parseLocalUrl(value: string): string {
  const url = localUrl(value, 'La URL', 'este equipo');
  url.hash = '';
  return url.href;
}

function localUrl(value: string, what: string, where: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`"${value}" no es una URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${what} tiene que ser http o https`);
  }
  if (url.username || url.password) throw new Error(`${what} no puede llevar usuario`);
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(`${what} debe apuntar a ${where}, no a "${url.hostname}"`);
  }
  return url;
}

/**
 * Credenciales ficticias que LocalStack acepta y documenta. No abren nada: solo se usan cuando el
 * endpoint ya se ha validado como local y el entorno no trae otras (ADR 0006). Sin ellas el AWS
 * SDK se niega a firmar las peticiones y la app de escritorio, que no tiene `.env`, no podría
 * descubrir nada.
 */
const LOCALSTACK_DUMMY_KEY = 'test';

const Env = z.object({
  PULSE_ENDPOINT: z.url().default('http://localhost:4566'),
  AWS_REGION: z.string().min(1).default('us-east-1'),
  PULSE_PORT: z.coerce.number().int().positive().default(4700),
  // Carpeta del proyecto observado, para leer su `pulse.config.json` con `pnpm dev` (ADR 0013).
  PULSE_PROJECT: z.string().optional(),
  // Vacías cuentan como ausentes: es lo que deja la plantilla `.env.example`.
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
});

export interface Credentials {
  accessKeyId: string;
  secretAccessKey: string;
}

export type Config = {
  endpoint: string;
  region: string;
  port: number;
  credentials: Credentials;
  /** Carpeta del proyecto observado. La app de escritorio no la usa: abre la que elige el usuario. */
  project?: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.parse(env);

  let endpoint: string;
  try {
    endpoint = parseLocalEndpoint(parsed.PULSE_ENDPOINT);
  } catch (error) {
    throw new Error(`PULSE_ENDPOINT: ${(error as Error).message}`, { cause: error });
  }

  return {
    endpoint,
    region: parsed.AWS_REGION,
    port: parsed.PULSE_PORT,
    ...(parsed.PULSE_PROJECT ? { project: parsed.PULSE_PROJECT } : {}),
    credentials: {
      accessKeyId: parsed.AWS_ACCESS_KEY_ID || LOCALSTACK_DUMMY_KEY,
      secretAccessKey: parsed.AWS_SECRET_ACCESS_KEY || LOCALSTACK_DUMMY_KEY,
    },
  };
}
