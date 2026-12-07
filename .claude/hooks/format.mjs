// Hook PostToolUse (Edit|Write): formatea con Prettier el fichero que Claude acaba de escribir.
// Usa el Prettier del proyecto y respeta .prettierignore; los tipos que no conoce se saltan.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const input = JSON.parse(readFileSync(0, 'utf8'));
const file = input.tool_response?.filePath ?? input.tool_input?.file_path;
if (!file) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const require = createRequire(join(root, 'package.json'));
// Se carga la entrada ESM de Prettier (require.resolve daría la CommonJS).
// En Windows, import() necesita una URL file:// y no una ruta con letra de unidad.
const prettierDir = dirname(require.resolve('prettier/package.json'));
const prettier = await import(pathToFileURL(join(prettierDir, 'index.mjs')).href);

const info = await prettier.getFileInfo(file, { ignorePath: join(root, '.prettierignore') });
if (info.ignored || !info.inferredParser) process.exit(0);

const options = (await prettier.resolveConfig(file)) ?? {};
const source = readFileSync(file, 'utf8');
const formatted = await prettier.format(source, { ...options, filepath: file });
if (formatted !== source) writeFileSync(file, formatted);
