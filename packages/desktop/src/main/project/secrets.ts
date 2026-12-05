// Archivos con secretos del proyecto observado. Los valores se ocultan aquí, en el proceso
// principal: la ventana nunca recibe el valor real (ADR 0005).

export const MASK = '••••';

/** `.env`, `.env.local`, `.env.production`…, salvo las plantillas que se suben al repositorio. */
export function isEnvFile(name: string): boolean {
  return /^\.env(\..+)?$/i.test(name) && !/^\.env\.(example|sample|template)$/i.test(name);
}

/** Claves y certificados privados: no se leen nunca. */
export function isSecretFile(name: string): boolean {
  return (
    /\.(pem|key|p12|pfx|jks|keystore)$/i.test(name) || /^id_(rsa|dsa|ecdsa|ed25519)/i.test(name)
  );
}

const ASSIGNMENT = /^(\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*=\s*)(.*)$/;

/**
 * Oculta los valores de un `.env` y conserva los nombres y los comentarios. Cualquier línea que no
 * sea una asignación, un comentario o una línea en blanco (por ejemplo, la continuación de un
 * valor entre comillas de varias líneas) se oculta entera: ante la duda, no se muestra.
 */
export function maskEnv(text: string): { content: string; masked: boolean } {
  let masked = false;
  const lines = text.split(/(\r?\n)/);
  const out = lines.map((line) => {
    if (line === '\n' || line === '\r\n') return line;
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) return line;
    const m = ASSIGNMENT.exec(line);
    if (m) {
      const value = m[2] ?? '';
      if (value.trim() === '') return line;
      masked = true;
      return `${m[1] ?? ''}${MASK}`;
    }
    masked = true;
    return MASK;
  });
  return { content: out.join(''), masked };
}
