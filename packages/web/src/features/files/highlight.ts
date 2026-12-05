// Resaltado de sintaxis con Shiki. Se usa el núcleo con el motor de expresiones regulares de
// JavaScript (sin WASM, así la CSP no necesita 'wasm-unsafe-eval') y cada lenguaje se carga solo
// cuando hace falta. Devuelve tokens, no HTML: el visor los pinta con React.
import type { HighlighterCore, ThemedToken } from 'shiki/core';
import type { Language } from './languages.js';

const THEME = 'github-dark-default';
/** Por encima de este tamaño se muestra en texto plano: resaltar sería lento. */
export const MAX_HIGHLIGHT_CHARS = 300_000;

const LOADERS: Record<Language, () => Promise<unknown>> = {
  typescript: () => import('shiki/langs/typescript.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  docker: () => import('shiki/langs/docker.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  hcl: () => import('shiki/langs/hcl.mjs'),
};

let highlighter: Promise<HighlighterCore> | null = null;

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
    ]);
    return createHighlighterCore({
      themes: [import('shiki/themes/github-dark-default.mjs')],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
  })();
  return highlighter;
}

/** Tokens por línea, o `null` si no se resalta (lenguaje desconocido o archivo muy grande). */
export async function tokenize(
  code: string,
  lang: Language | null,
): Promise<ThemedToken[][] | null> {
  if (!lang || code.length > MAX_HIGHLIGHT_CHARS) return null;
  const h = await getHighlighter();
  if (!h.getLoadedLanguages().includes(lang)) {
    await h.loadLanguage((await LOADERS[lang]()) as Parameters<HighlighterCore['loadLanguage']>[0]);
  }
  return h.codeToTokens(code, { lang, theme: THEME }).tokens;
}
