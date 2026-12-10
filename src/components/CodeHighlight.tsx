import { useEffect, useRef } from 'react';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, highlightSpecialChars, lineNumbers } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

/**
 * Read-only syntax highlighting for one tool row. This module is loaded only
 * when a row is expanded (`lazy(() => import('./CodeHighlight'))`), so the
 * entry chunk never pays for CodeMirror.
 */
const theme = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--text)', fontSize: '12.5px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.55' },
  '.cm-content': { padding: '6px 0' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--faint)',
    border: 'none',
    paddingInlineStart: '6px',
  },
});

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: 'var(--accent)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--success)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--warning)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--faint)', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.tagName], color: 'var(--info, var(--accent))' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--muted)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], fontWeight: '600' },
  { tag: [t.heading, t.strong], fontWeight: '700' },
  { tag: [t.link, t.url], color: 'var(--accent)' },
  { tag: t.invalid, color: 'var(--danger)' },
]);

function language(path: string): Extension[] {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'ts':
      return [javascript({ typescript: true })];
    case 'tsx':
      return [javascript({ typescript: true, jsx: true })];
    case 'jsx':
      return [javascript({ jsx: true })];
    case 'js':
    case 'mjs':
    case 'cjs':
      return [javascript()];
    case 'json':
      return [json()];
    case 'css':
      return [css()];
    case 'html':
    case 'htm':
      return [html()];
    case 'md':
    case 'mdx':
      return [markdown()];
    default:
      return [];
  }
}

export interface CodeHighlightProps {
  code: string;
  path: string;
}

export default function CodeHighlight({ code, path }: CodeHighlightProps) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!host.current) return;
    const state = EditorState.create({
      doc: code,
      extensions: [
        lineNumbers(),
        highlightSpecialChars(),
        syntaxHighlighting(highlight),
        theme,
        language(path),
        EditorView.editable.of(false),
        EditorState.readOnly.of(true),
        EditorView.lineWrapping,
      ],
    });
    const view = new EditorView({ state, parent: host.current });
    return () => view.destroy();
  }, [code, path]);

  return <div ref={host} dir="ltr" />;
}
