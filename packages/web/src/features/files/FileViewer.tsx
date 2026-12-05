// Visor de solo lectura de un archivo del proyecto, con números de línea y resaltado.
import type { FileContent } from '@pulse/shared';
import { useEffect, useState } from 'react';
import type { ThemedToken } from 'shiki/core';
import { projectApi } from '../../platform.js';
import { useProjectStore } from '../../store/project.js';
import { tokenize } from './highlight.js';
import { languageFor } from './languages.js';

type Loaded = { key: string } & (
  { content: FileContent; tokens: ThemedToken[][] | null } | { error: string }
);

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
    : `${Math.ceil(bytes / 1024)} KB`;

export function FileViewer({ path }: { path: string }) {
  const revision = useProjectStore((s) => s.revision);
  const [result, setResult] = useState<Loaded | null>(null);
  const name = path.split('/').at(-1) ?? path;
  // Lo leído vale para esta ruta y esta recarga; si cambian, se muestra «Abriendo…».
  const key = `${path}#${revision}`;
  const loaded = result?.key === key ? result : null;

  useEffect(() => {
    const api = projectApi();
    if (!api) return;
    let cancelled = false;
    api
      .read(path)
      .then(async (content) => {
        const tokens =
          content.kind === 'text'
            ? // Si el resaltado falla, se muestra en texto plano.
              await tokenize(content.content, languageFor(name)).catch(() => null)
            : null;
        if (!cancelled) setResult({ key, content, tokens });
      })
      .catch(() => {
        if (!cancelled)
          setResult({ key, error: 'No se pudo leer el archivo. ¿Se ha borrado o movido?' });
      });
    return () => {
      cancelled = true;
    };
  }, [path, name, key]);

  if (!loaded) return <p className="p-4 text-[13px] text-muted">Abriendo {name}…</p>;
  if ('error' in loaded) return <Notice tone="err">{loaded.error}</Notice>;

  const { content, tokens } = loaded;
  switch (content.kind) {
    case 'binary':
      return <Notice>Es un archivo binario: no se puede mostrar como texto.</Notice>;
    case 'secret':
      return <Notice>Es una clave o certificado privado: Pulse no lo lee.</Notice>;
    case 'too-large':
      return (
        <Notice>Pesa {formatSize(content.size)}: el visor solo abre archivos de hasta 1 MB.</Notice>
      );
    case 'text':
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          {content.masked && (
            <Notice tone="warn">
              Los valores de este archivo están ocultos. Pulse muestra los nombres, nunca los
              secretos.
            </Notice>
          )}
          <Code text={content.content} tokens={tokens} />
        </div>
      );
  }
}

function Notice({
  children,
  tone = 'info',
}: {
  children: string | string[] | React.ReactNode;
  tone?: 'info' | 'warn' | 'err';
}) {
  const color = tone === 'err' ? 'text-err' : tone === 'warn' ? 'text-warn' : 'text-soft';
  return (
    <p role="status" className={`border-b border-line bg-panel px-4 py-2.5 text-[13px] ${color}`}>
      {children}
    </p>
  );
}

function Code({ text, tokens }: { text: string; tokens: ThemedToken[][] | null }) {
  const lines = tokens ?? text.split(/\r?\n/).map((line) => [{ content: line } as ThemedToken]);
  // Un archivo que acaba en salto de línea no tiene una última línea vacía que mostrar.
  const shown =
    lines.length > 1 && lines.at(-1)?.every((t) => t.content === '') ? lines.slice(0, -1) : lines;
  const gutter = String(shown.length).length;

  return (
    <pre
      tabIndex={0}
      aria-label="Contenido del archivo"
      className="min-h-0 flex-1 overflow-auto bg-canvas py-2 font-mono text-[12.5px] leading-[1.6] text-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <code>
        {shown.map((line, i) => (
          <span key={i} className="code-line flex">
            <span
              aria-hidden="true"
              className="sticky left-0 shrink-0 bg-canvas pr-4 pl-4 text-right text-muted/70 select-none"
              style={{ width: `${gutter + 3}ch` }}
            >
              {i + 1}
            </span>
            <span className="pr-6 whitespace-pre">
              {line.map((t, j) => (
                <span
                  key={j}
                  style={{
                    color: t.color,
                    fontStyle: t.fontStyle && t.fontStyle & 1 ? 'italic' : undefined,
                  }}
                >
                  {t.content}
                </span>
              ))}
              {'\n'}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
}
