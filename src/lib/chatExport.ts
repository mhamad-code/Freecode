import type { Session } from './types';

/** One chat as readable Markdown. Contains only what the user already sees. */
export function chatMarkdown(session: Session): string {
  const lines: string[] = [`# ${session.title}`, '', new Date(session.updatedAt).toISOString(), ''];
  for (const message of session.messages) {
    if (message.kind === 'user') {
      lines.push('**User**', '', message.text, '');
      continue;
    }
    if (message.turn.final) lines.push('**Assistant**', '', message.turn.final, '');
    for (const block of message.turn.blocks) {
      if (block.type === 'text') lines.push(block.text, '');
      else lines.push(...block.group.actions.map((a) => `- \`${a.label}\` ${a.value}`), '');
    }
  }
  return lines.join('\n');
}

export function chatFileName(session: Session): string {
  const base = session.title
    .replace(/[^\w\u0600-\u06FF-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'chat'}.md`;
}

/** Triggers a browser download for this chat and returns the file name. */
export function downloadChat(session: Session): string {
  const name = chatFileName(session);
  const blob = new Blob([chatMarkdown(session)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return name;
}
