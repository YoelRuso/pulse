import { useEffect, useState } from 'react';

export function CopyButton({
  text,
  className,
  label = 'Copiar',
}: {
  text: string;
  className?: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  // La API del portapapeles solo existe en contextos seguros (https, localhost, Electron).
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  if (!clipboard) return null;

  return (
    <button
      type="button"
      onClick={() => {
        clipboard.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
      className={
        className ??
        'absolute top-2 right-2 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-semibold text-soft hover:text-ink'
      }
    >
      <span aria-live="polite">{copied ? 'Copiado' : label}</span>
    </button>
  );
}
