import { Suspense, lazy, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useI18n } from '../lib/i18n';

/**
 * The highlighter is its own chunk: it loads the first time a tool row is
 * opened, never on first paint.
 */
const Highlighter = lazy(() => import('./CodeHighlight'));

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--hover)]"
      aria-label={label ?? t('tool.copy')}
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? t('tool.copied') : t('tool.copy')}
    </button>
  );
}

export interface ChatCodeProps {
  path: string;
  code: string;
  /** Characters shown before the "show more" control (0 = no cap). */
  max?: number;
  /** A diff side: red for the old text, green for the new text. */
  tone?: 'add' | 'del';
  label?: string;
}

/** A code block with line numbers, copy and a cap for long content. */
export default function ChatCode({ path, code, max = 4000, tone, label }: ChatCodeProps) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const cut = max > 0 && code.length > max;
  const shown = all || !cut ? code : code.slice(0, max);
  const border =
    tone === 'del'
      ? 'color-mix(in srgb, var(--danger) 45%, var(--line))'
      : tone === 'add'
        ? 'color-mix(in srgb, var(--success) 45%, var(--line))'
        : 'var(--code-border)';
  const background =
    tone === 'del'
      ? 'color-mix(in srgb, var(--danger) 8%, var(--code-bg))'
      : tone === 'add'
        ? 'color-mix(in srgb, var(--success) 8%, var(--code-bg))'
        : 'var(--code-bg)';

  return (
    <div
      className="rounded-[10px] overflow-hidden"
      style={{ border: `1px solid ${border}`, background }}
      dir="ltr"
    >
      <div
        className="flex items-center gap-2 px-2 py-1 text-[11.5px] text-[var(--faint)]"
        style={{ borderBottom: `1px solid ${border}` }}
      >
        {label ? <span className="flex-none">{label}</span> : null}
        <span className="truncate font-mono">{path}</span>
        <span className="ms-auto flex-none">
          <CopyButton text={code} />
        </span>
      </div>
      <div className="max-h-[360px] overflow-auto">
        <Suspense
          fallback={
            <pre className="p-2 text-[12px] whitespace-pre-wrap break-words font-mono" dir="ltr">
              {shown}
            </pre>
          }
        >
          <Highlighter code={shown} path={path} />
        </Suspense>
      </div>
      {cut ? (
        <button
          type="button"
          onClick={() => setAll((value) => !value)}
          className="w-full px-2 py-1 text-[11.5px] text-[var(--accent)] text-start"
          style={{ borderTop: `1px solid ${border}` }}
        >
          {all ? t('tool.showLess') : t('tool.showMore')}
        </button>
      ) : null}
    </div>
  );
}
