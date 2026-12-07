// A qué LocalStack mira Pulse (ADR 0007). El backend valida además que el endpoint sea local:
// aquí solo se comprueba la forma, porque la regla de seguridad vive donde se usa.
import { z } from 'zod';

export const Connection = z.object({
  /** Origen de LocalStack: `http://localhost:4566`. */
  endpoint: z.url({ protocol: /^https?$/ }).max(200),
  /** Región de AWS, como `us-east-1` o `eu-south-2`. */
  region: z
    .string()
    .regex(/^[a-z]{2}(-[a-z]+)+-\d{1,2}$/, { message: 'Región no válida, por ejemplo us-east-1' }),
});
export type Connection = z.infer<typeof Connection>;

/** Lo que responde `/_localstack/health`, reducido a lo que Pulse enseña. */
export const LocalStackHealth = z.object({
  endpoint: z.string(),
  reachable: z.boolean(),
  version: z.string().optional(),
  edition: z.string().optional(),
  /** Servicios activos (`running` o `available`), por nombre. */
  services: z.array(z.string()),
});
export type LocalStackHealth = z.infer<typeof LocalStackHealth>;
