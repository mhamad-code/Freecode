import type { ChatMessage } from '../engine/providers/types';
import type { AgentSnapshot, Message } from './types';

/** Rough but stable: four characters per token, the usual English ratio. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

export const DEFAULT_WINDOW = 128_000;

export interface ContextSection {
  key: 'system' | 'tools' | 'instructions' | 'messages' | 'toolResults';
  tokens: number;
  note?: string;
}

export interface ToolResultSize {
  tool: string;
  tokens: number;
}

export interface ContextBreakdown {
  sections: ContextSection[];
  largest: ToolResultSize[];
  total: number;
  window: number;
  percent: number;
  /** Input tokens the provider reported for the last request, when it did. */
  reported?: number;
}

/** Above this share of the window a model-written summary is worth a request. */
export const SUMMARY_THRESHOLD = 70;

/**
 * Splits the exact context the model receives into the parts the user can act
 * on. Numbers come from the persisted agent snapshot (real message text and
 * the real system/tool strings), never from a canned estimate.
 */
export function contextBreakdown(
  snapshot: AgentSnapshot | undefined,
  fallback: { messages?: Message[]; window?: number } = {},
): ContextBreakdown {
  const window = fallback.window ?? DEFAULT_WINDOW;
  const parts: ContextSection[] = [];
  let largest: ToolResultSize[] = [];

  if (snapshot) {
    const system = snapshot.systemChars ?? 0;
    const instructions = snapshot.instructionChars ?? 0;
    const tools = snapshot.toolChars ?? 0;
    const messages = snapshot.messages;
    const systemOnly = Math.max(0, system - instructions);
    const estimated = messages
      .filter((m) => m.role !== 'system')
      .reduce((sum, m) => sum + estimateTokens(m.text ?? ''), 0);
    // A real token count from the provider beats the 4-chars heuristic; the
    // non-message parts are still estimated and subtracted from it.
    const reported = snapshot.lastUsage?.inTok ?? 0;
    const conversation =
      reported > 0 ? Math.max(0, reported - systemOnly - tools - instructions) : estimated;
    const toolMessages = messages.filter((m) => m.role === 'tool');
    largest = toolMessages
      .map((m) => ({ tool: m.toolCallId ?? 'tool', tokens: estimateTokens(m.text ?? '') }))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 5);
    parts.push({ key: 'system', tokens: estimateTokens('x'.repeat(systemOnly)) });
    parts.push({ key: 'tools', tokens: estimateTokens('x'.repeat(tools)) });
    parts.push({ key: 'instructions', tokens: estimateTokens('x'.repeat(instructions)) });
    parts.push({ key: 'messages', tokens: conversation, note: `${messages.length} messages` });
    parts.push({
      key: 'toolResults',
      tokens: largest.reduce((sum, item) => sum + item.tokens, 0),
      note: `${toolMessages.length} results`,
    });
  } else {
    const messages = fallback.messages ?? [];
    const text = messages
      .map((m) => (m.kind === 'user' ? m.text : m.turn.final))
      .join('\n');
    parts.push({ key: 'messages', tokens: estimateTokens(text), note: `${messages.length} messages` });
  }

  const total = parts.reduce((sum, part) => sum + part.tokens, 0);
  return {
    sections: parts,
    largest,
    total,
    window,
    percent: window > 0 ? Math.min(100, Math.round((total / window) * 100)) : 0,
    reported: snapshot?.lastUsage?.inTok,
  };
}

/**
 * A deterministic local summary of the conversation so far. Nothing is removed
 * from the UI: only the model's context is replaced, and only until the next
 * message makes the summary stale.
 */
export function buildSummary(messages: Message[], maxChars = 6000): string {
  const lines: string[] = [];
  for (const message of messages) {
    if (message.kind === 'user') {
      lines.push(`- User: ${message.text.replace(/\s+/g, ' ').slice(0, 300)}`);
    } else {
      const turn = message.turn;
      const actions = turn.blocks
        .flatMap((block) => (block.type === 'group' ? block.group.actions : []))
        .map((action) => `${action.label} ${action.value}`.trim());
      if (actions.length) lines.push(`  Tools: ${actions.slice(0, 6).join(', ')}`);
      if (turn.final) lines.push(`  Assistant: ${turn.final.replace(/\s+/g, ' ').slice(0, 500)}`);
      if (turn.error) lines.push(`  Error: ${turn.error.title}`);
    }
  }
  const text = lines.join('\n');
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n…` : text;
}

/** The history the model sees: a valid summary replaces everything before it. */
export function historyForModel(
  messages: Message[],
  compaction: { text: string; upTo: number } | undefined,
  toHistory: (items: Message[]) => ChatMessage[],
): ChatMessage[] {
  if (!compaction) return toHistory(messages);
  // A summary is only valid while no message was added after it was made.
  if (compaction.upTo !== messages.length) return toHistory(messages);
  return [
    {
      role: 'system',
      text: `Summary of the conversation so far (the full messages are still in the UI):\n${compaction.text}`,
    },
  ];
}
