// Configuración del backend, leída solo de variables de entorno.
// Las credenciales no se guardan aquí: el AWS SDK las lee del entorno por su cuenta.
import { z } from 'zod';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'localstack']);

const Env = z.object({
  PULSE_ENDPOINT: z.url().default('http://localhost:4566'),
  AWS_REGION: z.string().min(1).default('us-east-1'),
  PULSE_PORT: z.coerce.number().int().positive().default(4700),
});

export type Config = {
  endpoint: string;
  region: string;
  port: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.parse(env);

  // Principio 2 del README: solo local, nunca contra AWS real.
  const host = new URL(parsed.PULSE_ENDPOINT).hostname;
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`PULSE_ENDPOINT debe apuntar a un LocalStack local, no a "${host}"`);
  }

  return { endpoint: parsed.PULSE_ENDPOINT, region: parsed.AWS_REGION, port: parsed.PULSE_PORT };
}
