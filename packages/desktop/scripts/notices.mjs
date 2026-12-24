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

const packages = Object.values(JSON.parse(listing))
  .flat()
  .filter((p) => !p.name.startsWith('@pulse/'))
  .sort((a, b) => (a.name < b.name ? -1 : 1));
if (packages.length === 0) throw new Error('No se ha encontrado ninguna dependencia');

/** Los ficheros de licencia y avisos de un paquete. */
function texts(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && /^(licen[cs]e|copying|notice)/i.test(f.name))
    .map((f) => readFileSync(path.join(dir, f.name), 'utf8').trim());
}

const sections = packages.map((p) => {
  const found = [...new Set(p.paths.flatMap(texts))];
  const head = `${p.name} ${p.versions.join(', ')}\nLicencia: ${p.license}`;
  const source = p.homepage ? `\n${p.homepage}` : '';
  return `${head}${source}\n\n${found.join('\n\n') || 'El paquete no incluye el texto de su licencia.'}`;
});

const line = `\n\n${'='.repeat(80)}\n\n`;
writeFileSync(
  out,
  `Pulse incluye estos componentes de terceros, cada uno con su licencia.${line}${sections.join(line)}\n`,
);
console.log(`Licencias de ${packages.length} dependencias en ${path.relative(root, out)}`);
