// Junta las licencias de las dependencias que van dentro de la app en un solo fichero. Casi todas
// (MIT, Apache, BSD…) exigen que su texto acompañe a lo que se reparte, y al empaquetar el código se
// pierde. Las de Electron y Chromium ya las añade electron-builder.
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const out = path.resolve(import.meta.dirname, '..', 'dist', 'THIRD-PARTY-NOTICES.txt');

// `execSync` pasa por la consola del sistema: en Windows, pnpm es un `.cmd`.
const listing = execSync('pnpm licenses list --prod --json', {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});

/** Dependencias de desarrollo cuyo código acaba en la app: los estilos que genera Tailwind. */
const BUNDLED_DEV = ['packages/web/node_modules/tailwindcss'];

const bundled = BUNDLED_DEV.map((dir) => {
  const { name, version, license, homepage } = JSON.parse(
    readFileSync(path.join(root, dir, 'package.json'), 'utf8'),
  );
  return { name, versions: [version], license, homepage, paths: [path.join(root, dir)] };
});

const packages = [...Object.values(JSON.parse(listing)).flat(), ...bundled]
  .filter((p) => !p.name.startsWith('@pulse/'))
  .sort((a, b) => (a.name < b.name ? -1 : 1));

/** Los ficheros de licencia y avisos de un paquete. */
function texts(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && /^(licen[cs]e|copying|notice)/i.test(f.name))
    .map((f) => readFileSync(path.join(dir, f.name), 'utf8').trim());
}

const own = new Map(packages.map((p) => [p, [...new Set(p.paths.flatMap(texts))]]));

/** El texto de la licencia para los pocos paquetes que solo dicen cuál es. */
function standard(p) {
  if (p.license === 'MIT') {
    // El de Pulse, sin su primera línea de autoría.
    const mit = readFileSync(path.join(root, 'LICENSE'), 'utf8').trim();
    return mit.replace(
      /^Copyright .*$/m,
      `Copyright (c) ${p.author ?? `los autores de ${p.name}`}`,
    );
  }
  // La Apache 2.0 es igual para todos: vale la de otro paquete que sí la trae.
  const same =
    p.license === 'Apache-2.0' &&
    packages.find(
      (o) => o.license === p.license && own.get(o).some((t) => t.includes('TERMS AND CONDITIONS')),
    );
  if (same) return own.get(same).find((t) => t.includes('TERMS AND CONDITIONS'));
  throw new Error(
    `${p.name} (${p.license}) no trae el texto de su licencia: hay que añadirlo aquí`,
  );
}

const sections = packages.map((p) => {
  const found = own.get(p);
  const head = `${p.name} ${p.versions.join(', ')}\nLicencia: ${p.license}`;
  const source = p.homepage ? `\n${p.homepage}` : '';
  return `${head}${source}\n\n${found.length > 0 ? found.join('\n\n') : standard(p)}`;
});

const line = `\n\n${'='.repeat(80)}\n\n`;
writeFileSync(
  out,
  `Pulse incluye estos componentes de terceros, cada uno con su licencia.${line}${sections.join(line)}\n`,
);
console.log(`Licencias de ${packages.length} dependencias en ${path.relative(root, out)}`);
