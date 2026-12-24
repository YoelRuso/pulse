// El puerto de un servicio según la documentación del proyecto. Muchos equipos no lo fijan en la
// configuración: lo pasan al arrancar, y solo queda escrito en el comando de un README. Puro.
//
// Solo cuentan los comandos de los bloques de código, y solo los que se ejecutan en la carpeta de
// un servicio conocido (por su `cd`, o porque el documento está en ella). Si dos documentos dan
// puertos distintos para el mismo servicio, no se elige ninguno.
import type { Evidence } from '@pulse/shared';

/** Si un documento no tiene esto, no hace falta guardarlo. */
export const MENTIONS_PORT = /server\.port=|SERVER_PORT=/;

/** `--server.port=8085`, `-Dserver.port=8085` o `SERVER_PORT=8085`. */
const PORT = /(?:--server\.port=|-Dserver\.port=|\bSERVER_PORT=)(\d{2,5})(?!\d)/;

/**
 * Comandos cuyo puerto no es el de la carpeta en la que se ejecutan: `docker` publica el suyo con
 * `-p`, y Maven con `-pl` o `-f` arranca otro módulo.
 */
const ELSEWHERE = /\bdocker\b|\s(?:-pl|--projects|-f|--file)[\s=]/;

/** Une una ruta a otra, resolviendo `.` y `..`. `null` si se sale del proyecto. */
function join(from: string, to: string): string | null {
  const out = from ? from.split('/') : [];
  for (const part of to.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') out.push(part);
    else if (out.pop() === undefined) return null;
  }
  return out.join('/');
}

/** Las órdenes de los bloques de código, con las líneas que acaban en `\` ya unidas. */
function commands(content: string): { block: number; lines: { n: number; text: string }[] }[] {
  const out: { block: number; lines: { n: number; text: string }[] }[] = [];
  let fence: string | null = null;
  let block = 0;
  let open = false;
  content.split(/\r?\n/).forEach((raw, i) => {
    const text = raw.trim();
    const mark = /^(`{3,}|~{3,})/.exec(text)?.[1];
    if (fence === null) {
      if (mark) {
        fence = mark;
        block++;
        open = false;
      }
      return;
    }
    if (mark?.startsWith(fence) && text === mark) {
      fence = null;
      return;
    }
    if (!open && (text === '' || text.startsWith('#'))) return;
    const line = { n: i + 1, text: text.replace(/\\$/, '') };
    if (open) out.at(-1)!.lines.push(line);
    else out.push({ block, lines: [line] });
    open = text.endsWith('\\');
  });
  return out;
}

/** A dónde lleva un `cd`, o `null` si no se sabe (una variable, una ruta absoluta…). */
function changeDir(cwd: string | null, arg: string, dirs: ReadonlySet<string>): string | null {
  const to = arg.replace(/^["']|["']$/g, '').replace(/\\/g, '/');
  if (/^[/~$%-]|^[A-Za-z]:/.test(to)) return null;
  // Los documentos suelen escribir la ruta desde la raíz del proyecto, estén donde estén.
  const options = [join('', to), cwd === null ? null : join(cwd, to)];
  return options.find((d) => d !== null && dirs.has(d)) ?? options[1] ?? null;
}

/**
 * El puerto que la documentación da a cada servicio, por su carpeta. `dirs` son las carpetas de
 * los servicios.
 */
export function docPorts(
  docs: ReadonlyMap<string, string>,
  dirs: ReadonlySet<string>,
): Map<string, { port: number; evidence: Evidence }> {
  const found = new Map<string, { port: number; evidence: Evidence }>();
  const conflicts = new Set<string>();
  for (const [file, content] of docs) {
    const home = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
    const start = dirs.has(home) ? home : '';
    let block = 0;
    let cwd: string | null = start;
    for (const command of commands(content)) {
      // Cada bloque es otra terminal.
      if (command.block !== block) cwd = start;
      block = command.block;
      const whole = command.lines.map((l) => l.text).join(' ');
      for (const part of whole.split(/&&|;/)) {
        const cd = /^[\s$>(]*cd\s+("[^"]+"|'[^']+'|[^\s)]+)/.exec(part);
        if (cd) cwd = changeDir(cwd, cd[1]!, dirs);
        const match = PORT.exec(part);
        if (!match || ELSEWHERE.test(part) || cwd === null || !dirs.has(cwd)) continue;
        const port = Number(match[1]);
        if (port < 1 || port > 65535) continue;
        const known = found.get(cwd);
        if (known && known.port !== port) conflicts.add(cwd);
        if (known) continue;
        // Solo el trozo del puerto: en la misma línea puede haber una clave.
        const line = command.lines.find((l) => l.text.includes(match[0]))!.n;
        found.set(cwd, { port, evidence: { file, line, text: match[0] } });
      }
    }
  }
  for (const dir of conflicts) found.delete(dir);
  return found;
}
