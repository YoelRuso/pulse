// Lectura de ficheros de configuración para el análisis: `.properties` y un YAML sencillo (claves
// anidadas por sangría, sin listas ni anclas), los dos aplanados a `clave.con.puntos = valor` con
// su número de línea. Puro: no es un parser completo, solo lo que hace falta para encontrar
// puertos, URL y nombres de colas.

export interface Prop {
  key: string;
  value: string;
  line: number;
  /** La línea tal cual, recortada, para enseñarla como prueba. */
  text: string;
}

const clip = (s: string) => (s.length > 200 ? `${s.slice(0, 197)}...` : s);

export function parseProperties(content: string): Prop[] {
  const props: Prop[] = [];
  content.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === '' || line.startsWith('#') || line.startsWith('!')) return;
    const match = /^([^=:\s]+)\s*[=:]\s*(.*)$/.exec(line);
    if (!match) return;
    props.push({ key: match[1]!, value: match[2]!.trim(), line: i + 1, text: clip(line) });
  });
  return props;
}

export function parseYaml(content: string): Prop[] {
  const props: Prop[] = [];
  // Claves abiertas, por sangría.
  const stack: { indent: number; key: string }[] = [];
  content.split(/\r?\n/).forEach((raw, i) => {
    if (/^\s*(#|$)/.test(raw) || /^\s*-/.test(raw) || raw.trim() === '---') return;
    const match = /^(\s*)([^:#\s][^:#]*?)\s*:(?:\s+(.*))?$/.exec(raw);
    if (!match) return;
    const indent = match[1]!.length;
    while (stack.length > 0 && stack.at(-1)!.indent >= indent) stack.pop();
    const key = match[2]!.replace(/^["']|["']$/g, '');
    const value = (match[3] ?? '').replace(/\s+#.*$/, '').trim();
    const full = [...stack.map((s) => s.key), key].join('.');
    if (value === '' || value === '|' || value === '>') {
      stack.push({ indent, key });
      return;
    }
    props.push({
      key: full,
      value: value.replace(/^["'](.*)["']$/, '$1'),
      line: i + 1,
      text: clip(raw.trim()),
    });
  });
  return props;
}

/**
 * El valor con los marcadores de Spring resueltos a su valor por defecto: `${VAR:defecto}` pasa a
 * `defecto`. Un marcador sin valor por defecto no se puede saber sin el entorno: `null`.
 */
export function resolveDefaults(value: string): string | null {
  let out = value;
  for (let i = 0; i < 5 && out.includes('${'); i++) {
    let unresolved = false;
    out = out.replace(/\$\{([^}:]+)(?::([^}]*))?\}/g, (_m, _name: string, fallback?: string) => {
      if (fallback === undefined) {
        unresolved = true;
        return '';
      }
      return fallback;
    });
    if (unresolved) return null;
  }
  return out;
}

/** Las variables de entorno que nombra un valor: `${AVAILABILITY_BASE_URL:…}` → esa. */
export function placeholderNames(value: string): string[] {
  return [...value.matchAll(/\$\{([^}:]+)/g)].map((m) => m[1]!);
}
