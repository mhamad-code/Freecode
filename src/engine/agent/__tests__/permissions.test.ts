import { describe, expect, it } from 'vitest';
import { decide } from '../permissions';
import { runAgent, type AgentTool, type ModelFn } from '../loop';

describe('permission modes', () => {
  it('asks for every edit and every command in "Ask for everything"', () => {
    expect(decide('ask', 'low')).toBe('allow');
    expect(decide('ask', 'medium', { category: 'edit' })).toBe('ask');
    expect(decide('ask', 'medium', { category: 'command' })).toBe('ask');
    expect(decide('ask', 'high', { category: 'command' })).toBe('ask');
  });

  it('allows edits but asks for commands in "Ask only for commands and risky actions"', () => {
    expect(decide('risky', 'medium', { category: 'edit' })).toBe('allow');
    expect(decide('risky', 'medium', { category: 'command' })).toBe('ask');
    expect(decide('risky', 'high', { category: 'edit' })).toBe('ask');
    expect(decide('risky', 'low', { category: 'command' })).toBe('allow');
  });

  it('keeps "allow always" working for both modes', () => {
    expect(decide('ask', 'medium', { category: 'edit', hasRule: true })).toBe('allow');
    expect(decide('risky', 'medium', { category: 'command', hasRule: true })).toBe('allow');
  });

  it('asks for nothing in "Full access", except untrusted content', () => {
    expect(decide('allow-all', 'medium', { category: 'edit' })).toBe('allow');
    expect(decide('allow-all', 'medium', { category: 'command' })).toBe('allow');
    expect(decide('allow-all', 'high', { category: 'command' })).toBe('allow');
    expect(decide('allow-all', 'high', { category: 'command', untrustedContent: true })).toBe('ask');
  });

  it('never lets a read-only sub-agent write', () => {
    expect(decide('read-only', 'low', { category: 'edit' })).toBe('allow');
    expect(decide('read-only', 'medium', { category: 'edit' })).toBe('deny');
    expect(decide('read-only', 'high', { category: 'command' })).toBe('deny');
  });
});

/** Runs one turn where the model calls `toolName` once, then answers. */
async function runOne(
  toolName: string,
  risk: 'low' | 'medium' | 'high',
  permissionMode: 'ask' | 'risky' | 'allow-all',
): Promise<number> {
  let turn = 0;
  const model: ModelFn = async () => {
    turn += 1;
    if (turn === 1) {
      return {
        text: '',
        thinking: '',
        toolCalls: [{ id: 'c1', name: toolName, arguments: '{"path":"a.ts"}' }],
      };
    }
    return { text: 'done', thinking: '', toolCalls: [] };
  };
  const tool: AgentTool = {
    name: toolName,
    description: 'test tool',
    parameters: { type: 'object' },
    risk,
    run: async () => 'ok',
  };
  let asked = 0;
  await runAgent({
    model,
    modelId: 'test',
    messages: [{ role: 'user', text: 'go' }],
    tools: [tool],
    permissionMode,
    ask: async () => {
      asked += 1;
      return 'allow';
    },
  });
  return asked;
}

describe('the loop applies the chosen mode', () => {
  it('asks before a file edit in "ask" mode', async () => {
    expect(await runOne('write_file', 'medium', 'ask')).toBe(1);
  });

  it('lets a file edit through in "risky" mode', async () => {
    expect(await runOne('write_file', 'medium', 'risky')).toBe(0);
  });

  it('still asks before a command in "risky" mode', async () => {
    expect(await runOne('run_command', 'medium', 'risky')).toBe(1);
  });

  it('asks for nothing in "allow-all" mode', async () => {
    expect(await runOne('run_command', 'medium', 'allow-all')).toBe(0);
  });
});
