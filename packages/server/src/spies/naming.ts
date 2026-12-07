// Nombres y política de las colas espía (ADR 0010). Puro: sin SDK, para que el descubrimiento y el
// gestor de espías compartan la misma regla de «esto lo creó Pulse».

export const SPY_PREFIX = 'pulse-spy-';
export const SPY_TAG_KEY = 'pulse:spy';
export const SPY_TAG_VALUE = 'true';
/** Patrón de EventBridge que deja pasar cualquier evento (comprobado en LocalStack con TestEventPattern). */
export const ALL_EVENTS_PATTERN = '{"source":[{"prefix":""}]}';

export type SpyKind = 'sns' | 'events';

// Las reglas de EventBridge admiten 64 caracteres y las colas SQS 80: se usa el más estricto.
const MAX_NAME_LENGTH = 64;

/** Último segmento de un nombre, ARN o URL: `…:cola`, `…/cola` o `cola`. */
function lastSegment(value: string): string {
  return value.split(/[:/]/).at(-1) ?? value;
}

/** Un nombre de cola/regla de Pulse: empieza por SPY_PREFIX. Acepta el nombre o un ARN/URL que acabe en él. */
export function isSpyName(nameOrArnOrUrl: string): boolean {
  return lastSegment(nameOrArnOrUrl).startsWith(SPY_PREFIX);
}

/** FNV-1a de 32 bits sobre los bytes UTF-8, en 8 dígitos hexadecimales. No es criptográfico: solo distingue. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Nombre estable de la espía de un recurso: `pulse-spy-<kind>-<nombre saneado>-<hash>`, solo
 * [A-Za-z0-9_-], como mucho 64 caracteres (las reglas de EventBridge admiten 64 y las colas 80).
 * El nombre del recurso sale del ARN (último segmento tras `:` o `/`); el hash (8 hex, FNV-1a de
 * 32 bits del ARN completo) distingue recursos con el mismo nombre en otra cuenta o región.
 */
export function spyName(kind: SpyKind, resourceArn: string): string {
  const head = `${SPY_PREFIX}${kind}-`;
  const tail = `-${fnv1a(resourceArn)}`;
  const room = MAX_NAME_LENGTH - head.length - tail.length;
  const name = lastSegment(resourceArn)
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, room);
  return `${head}${name}${tail}`;
}

/** Política de la cola espía: solo `service` puede enviarle mensajes y solo desde `sourceArn`. JSON. */
export function spyQueuePolicy(
  queueArn: string,
  sourceArn: string,
  service: 'sns.amazonaws.com' | 'events.amazonaws.com',
): string {
  return JSON.stringify({
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'PulseSpy',
        Effect: 'Allow',
        Principal: { Service: service },
        Action: 'sqs:SendMessage',
        Resource: queueArn,
        Condition: { ArnEquals: { 'aws:SourceArn': sourceArn } },
      },
    ],
  });
}
