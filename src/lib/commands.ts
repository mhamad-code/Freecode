export interface SlashCommand {
  name: string;
  description: string;
  /** Shown in the completion list, e.g. "/mode plan". */
  usage?: string;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { name: 'compact', description: 'Summarize the conversation to free context (messages stay)' },
  { name: 'context', description: 'Show what fills the context window' },
  { name: 'review', description: 'Ask the agent to review the current changes' },
  { name: 'export', description: 'Download a .freecode backup of this workspace' },
  { name: 'new', description: 'Start a new chat' },
  { name: 'mode', description: 'Switch mode', usage: '/mode build|plan|mission|skills' },
  { name: 'model', description: 'Choose the model for this chat', usage: '/model <id>' },
  { name: 'skills', description: 'Open Settings → Skills' },
];

/** "/comp" → "compact" when the typed command is unique. */
export function commandMatches(text: string): SlashCommand[] {
  const query = text.replace(/^\//, '').toLowerCase();
  if (!query || query.includes(' ')) return [];
  return SLASH_COMMANDS.filter((command) => command.name.startsWith(query));
}

export function parseCommand(text: string): { name: string; args: string[] } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;
  const [head, ...args] = trimmed.slice(1).split(/\s+/);
  if (!head) return null;
  return { name: head.toLowerCase(), args };
}
