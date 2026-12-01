import { describe, expect, it } from 'vitest';
import { buildSummary, contextBreakdown, historyForModel, estimateTokens } from '../contextWindow';
import { collectInstructions, INSTRUCTIONS_LIMIT } from '../instructions';
import type { AgentSnapshot, Message } from '../types';

const user = (text: string): Message => ({ id: text, role: 'user', kind: 'user', text, at: 0 });

describe('context breakdown', () => {
  it('splits the real snapshot into its parts and totals them', () => {
    const snapshot: AgentSnapshot = {
      messages: [
        { role: 'system', text: 'x'.repeat(400) },
        { role: 'user', text: 'y'.repeat(40) },
        { role: 'tool', toolCallId: 'call_1', text: 'z'.repeat(800) },
      ],
      completed: {},
      systemChars: 400,
      toolChars: 120,
      instructionChars: 80,
    };
    const result = contextBreakdown(snapshot, { window: 1000 });
    const byKey = Object.fromEntries(result.sections.map((s) => [s.key, s.tokens]));
    expect(byKey.system).toBe(estimateTokens('x'.repeat(320)));
    expect(byKey.instructions).toBe(20);
    expect(byKey.tools).toBe(30);
    expect(byKey.messages).toBe(10 + 200);
    expect(result.largest[0]).toEqual({ tool: 'call_1', tokens: 200 });
    expect(result.total).toBe(result.sections.reduce((sum, s) => sum + s.tokens, 0));
    expect(result.percent).toBeGreaterThan(0);
  });

  it('falls back to the visible messages when no snapshot was saved', () => {
    const result = contextBreakdown(undefined, { messages: [user('hello')] });
    expect(result.total).toBe(2);
    expect(result.sections).toHaveLength(1);
  });
});

describe('compaction', () => {
  it('summarizes users, tools and answers without dropping the conversation', () => {
    const messages: Message[] = [
      user('Build the header'),
      {
        id: 'a',
        role: 'assistant',
        kind: 'assistant',
        turn: {
          id: 'a',
          blocks: [
            {
              type: 'group',
              id: 'g',
              group: {
                id: 'g',
                done: true,
                actions: [{ id: 'x', kind: 'edit', label: 'write_file', value: 'a.ts', status: 'done' }],
              },
            },
          ],
          final: 'Done with the header',
          followUps: [],
          running: false,
          startedAt: 0,
          collapsed: true,
        },
      },
    ];
    const summary = buildSummary(messages);
    expect(summary).toContain('Build the header');
    expect(summary).toContain('write_file a.ts');
    expect(summary).toContain('Done with the header');
  });

  it('uses the summary only while the conversation has not changed', () => {
    const messages = [user('one'), user('two')];
    const toHistory = (items: Message[]) => items.map((m) => ({ role: 'user' as const, text: (m as { text: string }).text }));
    const fresh = historyForModel(messages, { text: 'S', upTo: 2 }, toHistory);
    expect(fresh).toHaveLength(1);
    expect(fresh[0].text).toContain('Summary of the conversation');
    const stale = historyForModel(messages, { text: 'S', upTo: 1 }, toHistory);
    expect(stale.map((m) => m.text)).toEqual(['one', 'two']);
  });
});

describe('project instructions', () => {
  it('reads AGENTS.md and .freecode/rules.md, then the global text', () => {
    const result = collectInstructions(
      { 'AGENTS.md': 'Rule A', '.freecode/rules.md': 'Rule B', 'README.md': 'ignore' },
      'Global G',
    );
    expect(result.sources).toEqual(['AGENTS.md', '.freecode/rules.md', 'global']);
    expect(result.text.indexOf('Rule A')).toBeLessThan(result.text.indexOf('Rule B'));
    expect(result.text).toContain('Global G');
    expect(result.truncated).toBe(false);
  });

  it('cuts at the 16 KB cap and reports the truncation', () => {
    const big = 'a'.repeat(INSTRUCTIONS_LIMIT + 500);
    const result = collectInstructions({ 'AGENTS.md': big }, '');
    expect(result.text.length).toBe(INSTRUCTIONS_LIMIT);
    expect(result.truncated).toBe(true);
    expect(result.bytes).toBeGreaterThan(INSTRUCTIONS_LIMIT);
  });
});
