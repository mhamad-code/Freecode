/** The hard cap for everything the agent receives as project instructions. */
export const INSTRUCTIONS_LIMIT = 16_000;

export const INSTRUCTION_FILES = ['AGENTS.md', '.freecode/rules.md'] as const;

export interface InstructionsResult {
  text: string;
  sources: string[];
  bytes: number;
  truncated: boolean;
}

/**
 * Project instructions come from AGENTS.md and .freecode/rules.md in the
 * workspace, then the user's global instructions. They are concatenated in
 * that order and cut at the cap; the caller shows `truncated` instead of
 * silently dropping rules.
 */
export function collectInstructions(
  files: Record<string, string>,
  global = '',
): InstructionsResult {
  const parts: string[] = [];
  const sources: string[] = [];
  for (const path of INSTRUCTION_FILES) {
    const text = files[path]?.trim();
    if (!text) continue;
    sources.push(path);
    parts.push(`## ${path}\n${text}`);
  }
  const globalText = global.trim();
  if (globalText) {
    sources.push('global');
    parts.push(`## Global instructions\n${globalText}`);
  }
  const full = parts.join('\n\n');
  const bytes = full.length;
  const text = full.slice(0, INSTRUCTIONS_LIMIT);
  return { text, sources, bytes, truncated: bytes > INSTRUCTIONS_LIMIT };
}

/** A ready-to-edit AGENTS.md that matches this project's real conventions. */
export const AGENTS_TEMPLATE = `# AGENTS.md

## Stack
Vite + React + TypeScript. Zustand for state. No server of our own.

## Rules
- Read a file before editing it; make the smallest correct change.
- No hard-coded colours: use the theme tokens.
- All UI text goes through \`src/lib/i18n.ts\` (English and Arabic).
- Never print, log or commit secrets.
- Run the typecheck and the affected tests before saying a change works.

## Commands
- \`npm run dev\` — dev server
- \`npx tsc -b\` — typecheck
- \`npx vitest run\` — unit tests
- \`npm run build\` — production build + bundle guard
`;
