// El puerto de un servicio según la documentación del proyecto. Muchos equipos no lo fijan en la
// configuración: lo pasan al arrancar, y solo queda escrito en el comando de un README. Puro.
//
// Un puerto equivocado es peor que ninguno, así que solo se acepta lo que se entiende entero: un
// comando que arranca el servicio de la carpeta en la que se ejecuta, dentro de un bloque de
// código de consola. Lo demás (contenedores, subconsolas, otros módulos, pruebas) no cuenta, y si
// dos documentos dan puertos distintos para el mismo servicio no se elige ninguno.
import type { Evidence } from '@pulse/shared';

/** Si un documento no tiene esto, no hace falta guardarlo. */
export const MENTIONS_PORT = /server\.port=|SERVER_PORT=/;

/** `--server.port=8085`, `-Dserver.port=8085` o `SERVER_PORT=8085`. */
const PORT = /(?:--server\.port=|-Dserver\.port=|\bSERVER_PORT=)(\d{2,5})(?!\d)/g;

/** Los bloques sin lenguaje también suelen ser de consola. Un YAML o un `.env` no lo son. */
const SHELLS =
  /^(|bash|sh|shell|zsh|fish|console|terminal|shell-?session|powershell|pwsh|ps1?|cmd|bat|batch)$/i;

/** Variables delante del comando (`CLAVE=valor ./mvnw …`), con sus comillas. */
const ENV = String.raw`(?:\w+=(?:"[^"]*"|'[^']*'|[^\s"'])*\s+)*`;
const TOOL = String.raw`(?:\.[\\/])?`;
const MAVEN = new RegExp(
  String.raw`^${ENV}${TOOL}mvnw?(?:\.cmd)?\s(?:.*\s)?spring-boot:(?:run|test-run|start)(?=\s|$)`,
);
const GRADLE = new RegExp(
  String.raw`^${ENV}${TOOL}gradlew?(?:\.bat)?\s(?:.*\s)?boot(?:Test)?Run(?=\s|$)`,
);
/** Solo un `.jar` de la propia carpeta: el de `../otro/target` es otro servicio. */
const JAR = new RegExp(
  String.raw`^${ENV}java\s(?:.*\s)?-jar\s+["']?(?:\.\/)?(?:target\/|build\/libs\/)?[^\s/\\"']+\.jar(?=["'\s]|$)`,
);
/** Maven y Gradle, con esto, trabajan sobre otra carpeta u otro módulo. */
const OTHER_MODULE =
  /\s(?:-pl\S*|--projects|-f|--file|-p|--project-dir|-b|--build-file)(?=[\s=]|$)/;

const startsHere = (command: string) =>
  JAR.test(command) ||
  ((MAVEN.test(command) || GRADLE.test(command)) && !OTHER_MODULE.test(command));

/** Cualquier forma de cambiar de carpeta. La que no es un `cd` sencillo no se intenta seguir. */
const MOVES = /(?:^|\s)(?:cd|chdir|pushd|popd|sl|set-location|push-location|pop-location)(?=\s|$)/i;
const SIMPLE_CD = /^cd\s+("[^"]+"|'[^']+'|[^\s"']+)$/;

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

interface Command {
  text: string;
  /** Las líneas que ocupa, para decir en cuál está el puerto. */
  lines: { n: number; text: string }[];
}

/** Los bloques de consola de un documento, cada uno con sus comandos. */
function shellBlocks(content: string): Command[][] {
  const blocks: Command[][] = [];
  let fence: string | null = null;
  let commands: Command[] | null = null;
  let open: Command | null = null;
  content.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const mark = /^(`{3,}|~{3,})\s*([^\s`{]*)/.exec(line);
    if (fence === null) {
      if (!mark) return;
      fence = mark[1]!;
      commands = SHELLS.test(mark[2]!) ? [] : null;
      if (commands) blocks.push(commands);
      open = null;
      return;
    }
    if (mark && line === mark[1] && line.startsWith(fence)) {
      fence = null;
      return;
    }
    if (!commands) return;
    // Sin el símbolo de la consola ni los comentarios.
    const text = line.replace(/^[$>]\s+/, '').replace(/(^|\s)#.*$/, '');
    // `\` en bash, `` ` `` en PowerShell y `^` en cmd: el comando sigue en la línea siguiente.
    const more = /[\\`^]$/.test(text);
    const piece = { n: i + 1, text: (more ? text.slice(0, -1) : text).trim() };
    if (open) {
      open.text = `${open.text} ${piece.text}`.trim();
      open.lines.push(piece);
    } else if (piece.text) {
      open = { text: piece.text, lines: [piece] };
      commands.push(open);
    }
    if (!more) open = null;
  });
  return blocks;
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

  const note = (dir: string, text: string, command: Command, file: string) => {
    const matches = [...text.matchAll(PORT)];
    const port = Number(matches[0]?.[1]);
    if (!matches[0] || port < 1 || port > 65535) return;
    const known = found.get(dir)?.port ?? port;
    if (matches.some((m) => Number(m[1]) !== known)) conflicts.add(dir);
    if (found.has(dir)) return;
    // Solo el trozo del puerto: en la misma línea puede haber una clave.
    const token = matches[0][0];
    const line = command.lines.find((l) => l.text.includes(token))?.n;
    found.set(dir, { port, evidence: { file, ...(line ? { line } : {}), text: token } });
  };

  for (const [file, content] of docs) {
    const home = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
    for (const commands of shellBlocks(content)) {
      // Cada bloque es otra terminal, en la carpeta del documento. `null`: no se sabe dónde se está.
      let cwd: string | null = home;
      let moved = false;
      for (const command of commands) {
        // Con un `&` al final va en segundo plano: su `cd` no afecta a lo que sigue.
        const background = /[^&]&$/.test(command.text);
        const text = background ? command.text.slice(0, -1).trim() : command.text;
        const before: { cwd: string | null; moved: boolean } = { cwd, moved };
        // Subconsolas, tuberías y otros `&`: no se siguen. Si cambian de carpeta, se pierde la pista.
        if (/[()|]|(^|[^&])&(?!&)/.test(text)) {
          if (/\b(?:cd|chdir|pushd|popd|sl|set-location|push-location|pop-location)\b/i.test(text))
            cwd = null;
          continue;
        }
        for (const part of text.split(/&&|;/).map((p) => p.trim())) {
          if (MOVES.test(part)) {
            const arg: string | undefined = SIMPLE_CD.exec(part)?.[1];
            const to: string = (arg ?? '').replace(/^["']|["']$/g, '').replace(/\\/g, '/');
            if (cwd === null || to === '' || /^[/~$%-]|^[A-Za-z]:/.test(to)) cwd = null;
            else {
              const next: string | null = join(cwd, to);
              // Muchos documentos escriben el primer `cd` desde la raíz, estén donde estén.
              const fromRoot = moved ? null : join('', to);
              cwd =
                fromRoot !== null && dirs.has(fromRoot) && !(next !== null && dirs.has(next))
                  ? fromRoot
                  : next;
            }
            moved = true;
          } else if (cwd !== null && dirs.has(cwd) && startsHere(part)) {
            note(cwd, part, command, file);
          }
        }
        if (background) ({ cwd, moved } = before);
      }
    }
  }
  for (const dir of conflicts) found.delete(dir);
  return found;
}
