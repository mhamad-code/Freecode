import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  FilePen,
  FileText,
  GitBranch,
  List,
  Search,
  Sparkles,
  SquareTerminal,
  Wand2,
  Wrench,
} from 'lucide-react';
import clsx from 'clsx';
import { useI18n } from '../lib/i18n';
import { useRuntime } from '../runtime/state';
import { toolIcon, toolLabel, type ToolIconKind } from '../lib/toolDetail';
import type { Action } from '../lib/types';
import ChatCode, { CopyButton } from './ChatCode';

const ICONS: Record<ToolIconKind, ReactNode> = {
  read: <FileText size={14} />,
  edit: <FilePen size={14} />,
  search: <Search size={14} />,
  list: <List size={14} />,
  run: <SquareTerminal size={14} />,
  preview: <ExternalLink size={14} />,
  git: <GitBranch size={14} />,
  plan: <Sparkles size={14} />,
  skill: <Wand2 size={14} />,
  generic: <Wrench size={14} />,
};

const OUTPUT_CAP = 3000;

/** Long text with a "show more" control, so a row never floods the chat. */
function Output({ text, mono = true }: { text: string; mono?: boolean }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const cut = text.length > OUTPUT_CAP;
  const shown = all || !cut ? text : `${text.slice(0, OUTPUT_CAP)}\n…`;
  return (
    <div className="rounded-[10px] overflow-hidden" style={{ border: '1px solid var(--code-border)', background: 'var(--code-bg)' }}>
      <div className="max-h-[320px] overflow-auto relative" dir="ltr">
        <div className="absolute top-1 end-1 z-10">
          <CopyButton text={text} />
        </div>
        <pre
          className={clsx('p-2 pe-16 text-[12.5px] whitespace-pre-wrap break-words', mono && 'font-mono')}
          dir="ltr"
        >
          {shown || t('tool.noOutput')}
        </pre>
      </div>
      {cut ? (
        <button
          type="button"
          onClick={() => setAll((value) => !value)}
          className="w-full px-2 py-1 text-[11.5px] text-[var(--accent)] text-start"
          style={{ borderTop: '1px solid var(--code-border)' }}
        >
          {all ? t('tool.showLess') : t('tool.showMore')}
        </button>
      ) : null}
    </div>
  );
}

/** grep / list_files results as a compact list instead of a blob. */
function ResultList({ text }: { text: string }) {
  const { t } = useI18n();
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 40);
  if (!lines.length) return <p className="text-[12.5px] text-[var(--muted)]">{t('tool.noOutput')}</p>;
  return (
    <ul className="rounded-[10px] px-2 py-1.5 flex flex-col gap-0.5" style={{ border: '1px solid var(--code-border)', background: 'var(--code-bg)' }} dir="ltr">
      {lines.map((line, index) => (
        <li key={`${index}-${line}`} className="font-mono text-[12px] truncate text-[var(--muted)]">
          {line.length > 160 ? `${line.slice(0, 160)}…` : line}
        </li>
      ))}
    </ul>
  );
}

function PreviewBody({ action }: { action: Action }) {
  const { t } = useI18n();
  const runtime = useRuntime();
  const url = runtime.serverUrl ?? runtime.previewUrl;
  const running = runtime.previewPhase === 'running' || runtime.serverPhase === 'running';
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[12.5px] text-[var(--muted)]">
        {running ? t('tool.previewStarted') : t('tool.noOutput')}
      </p>
      {url ? (
        <div className="flex items-center gap-2">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px]"
            style={{ border: '1px solid var(--line-strong)', color: 'var(--accent)' }}
            dir="ltr"
          >
            <ExternalLink size={12} />
            {t('tool.openPreview')}
          </a>
          <CopyButton text={url} />
        </div>
      ) : null}
      {action.output ? <Output text={action.output} /> : null}
    </div>
  );
}

/** The expanded body of one tool call, chosen by the tool. */
function Body({ action }: { action: Action }) {
  const tool = action.tool ?? action.label;
  const detail = action.detail ?? {};
  const output = action.output ?? action.result ?? '';

  if (tool === 'write_file') {
    return <ChatCode path={detail.path ?? action.value} code={detail.content ?? ''} max={20000} />;
  }
  if (tool === 'edit_file' || tool === 'multi_edit') {
    const path = detail.path ?? action.value;
    return (
      <div className="flex flex-col gap-1.5">
        <ChatCode path={path} code={detail.before ?? ''} tone="del" label="−" max={8000} />
        <ChatCode path={path} code={detail.after ?? ''} tone="add" label="+" max={8000} />
      </div>
    );
  }
  if (tool === 'apply_patch') {
    return (
      <ChatCode
        path={detail.path || 'patch'}
        code={detail.content ?? output}
        max={12000}
      />
    );
  }
  if (tool === 'read_file') {
    return <ChatCode path={detail.path ?? action.value} code={output} max={4000} />;
  }
  if (tool === 'run_command' || tool === 'shell_status' || tool === 'shell_kill') {
    return (
      <div className="flex flex-col gap-1.5">
        {detail.command ? (
          <div className="flex items-center gap-2 rounded-[8px] px-2 py-1" style={{ border: '1px solid var(--code-border)', background: 'var(--code-bg)' }} dir="ltr">
            <code className="font-mono text-[12.5px] flex-1 truncate">{detail.command}</code>
            <CopyButton text={detail.command} />
          </div>
        ) : null}
        <Output text={output} />
      </div>
    );
  }
  if (tool === 'preview_open' || tool === 'preview_reload') {
    return <PreviewBody action={action} />;
  }
  if (tool === 'grep' || tool === 'list_files' || tool === 'find_symbol') {
    return <ResultList text={output} />;
  }
  return <Output text={output} />;
}

export interface ToolCallRowProps {
  action: Action;
  /** Nested inside a sub-agent block. */
  nested?: boolean;
}

/** One readable action row: icon, label, state, and an expandable body. */
export default function ToolCallRow({ action, nested = false }: ToolCallRowProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const tool = action.tool ?? action.label;
  const running = action.status === 'running';
  const failed = action.ok === false;
  const { key, target } = toolLabel(tool, action.detail ?? {});
  const label = t(key, { target });

  return (
    <div className={clsx(nested && 'ps-4')}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? t('tool.hideDetails') : t('tool.showDetails')}
        className="w-full flex items-center gap-2 py-1 text-start text-[13.5px] leading-snug rounded-md hover:bg-[var(--hover)]"
      >
        <span
          className="w-[15px] flex-none grid place-items-center"
          style={{ color: failed ? 'var(--danger)' : running ? 'var(--info)' : 'var(--muted)' }}
        >
          {running ? (
            <span className="spinner" aria-label={t('tool.running')} />
          ) : failed ? (
            <AlertTriangle size={14} />
          ) : (
            ICONS[toolIcon(tool)]
          )}
        </span>
        <span className="flex-1 min-w-0 truncate" dir="auto">
          {label}
        </span>
        {failed ? (
          <span className="flex-none text-[11.5px]" style={{ color: 'var(--danger)' }}>
            {t('tool.failed')}
          </span>
        ) : null}
        <ChevronDown
          size={13}
          className="flex-none text-[var(--faint)]"
          style={{ transform: open ? undefined : 'rotate(-90deg)', transition: 'transform .16s' }}
        />
      </button>
      {open ? (
        <div className="pb-2" dir="auto">
          <Body action={action} />
        </div>
      ) : null}
    </div>
  );
}

/** All the calls one sub-agent made, collapsed behind its role name. */
export function SubAgentBlock({ role, actions }: { role: string; actions: Action[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const running = actions.some((action) => action.status === 'running');
  const failed = actions.some((action) => action.ok === false);
  return (
    <div className="mt-0.5">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 py-1 text-start text-[13px] rounded-md"
        style={{ color: 'var(--muted)' }}
      >
        <span className="w-[15px] flex-none grid place-items-center">
          {running ? <span className="spinner" /> : failed ? <AlertTriangle size={13} /> : <Sparkles size={13} />}
        </span>
        <span className="flex-1 min-w-0 truncate">
          {t('tool.subagent', { role })} · {actions.length}
        </span>
        <ChevronDown
          size={13}
          className="flex-none text-[var(--faint)]"
          style={{ transform: open ? undefined : 'rotate(-90deg)', transition: 'transform .16s' }}
        />
      </button>
      {open ? (
        <div className="ps-4">
          {actions.map((action) => (
            <ToolCallRow key={action.id} action={action} nested />
          ))}
        </div>
      ) : null}
    </div>
  );
}
