// Lenguaje de resaltado según el nombre del archivo. Solo los habituales en los proyectos que
// Pulse observa; el resto se muestra como texto plano.

export type Language =
  | 'typescript'
  | 'tsx'
  | 'javascript'
  | 'json'
  | 'yaml'
  | 'python'
  | 'docker'
  | 'markdown'
  | 'shellscript'
  | 'hcl';

const BY_EXTENSION: Record<string, Language> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'tsx',
  json: 'json',
  jsonc: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  py: 'python',
  md: 'markdown',
  sh: 'shellscript',
  bash: 'shellscript',
  tf: 'hcl',
  hcl: 'hcl',
};

export function languageFor(fileName: string): Language | null {
  const name = fileName.toLowerCase();
  if (name === 'dockerfile' || name.startsWith('dockerfile.') || name.endsWith('.dockerfile')) {
    return 'docker';
  }
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return null;
  return BY_EXTENSION[name.slice(dot + 1)] ?? null;
}
