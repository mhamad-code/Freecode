import { describe, expect, it } from 'vitest';
import { runAgent, type AgentEvent, type ModelFn } from '../loop';

const writeTool = {
  name: 'write_file',
  description: 'write',
  parameters: { type: 'object' },
  risk: 'medium' as const,
  run: async () => 'Wrote a.ts',
};

describe('automatic verification', () => {
  it('feeds a failed verification back and stops after two rounds', async () => {
    let turn = 0;
    const model: ModelFn = async () => {
      turn += 1;
      return turn === 1
        ? { text: '', thinking: '', toolCalls: [{ id: 'c1', name: 'write_file', arguments: '{"path":"a.ts"}' }] }
        : { text: 'done', thinking: '', toolCalls: [] };
    };
    const events: AgentEvent[] = [];
    let verified = 0;
    const result = await runAgent({
      model,
      modelId: 'test',
      messages: [{ role: 'user', text: 'go' }],
      tools: [writeTool],
      permissionMode: 'allow-all',
      ask: async () => 'allow',
      verify: async () => {
        verified += 1;
        return 'npm run build exited with code 1.';
      },
      onEvent: (event) => events.push(event),
    });
    expect(verified).toBe(2);
    expect(result.text).toBe('done');
    expect(result.messages.filter((m) => /Verification failed/.test(m.text ?? ''))).toHaveLength(2);
    expect(events.some((e) => e.type === 'notice' && /Verification/.test(e.text))).toBe(true);
  });

  it('does not verify a turn that wrote nothing', async () => {
    let verified = 0;
    await runAgent({
      model: async () => ({ text: 'no changes', thinking: '', toolCalls: [] }),
      modelId: 'test',
      messages: [{ role: 'user', text: 'hi' }],
      tools: [writeTool],
      permissionMode: 'allow-all',
      ask: async () => 'allow',
      verify: async () => {
        verified += 1;
        return null;
      },
    });
    expect(verified).toBe(0);
  });

  it('reports a clean verification and finishes', async () => {
    let turn = 0;
    let verified = 0;
    const result = await runAgent({
      model: async () => {
        turn += 1;
        return turn === 1
          ? { text: '', thinking: '', toolCalls: [{ id: 'c1', name: 'write_file', arguments: '{"path":"a.ts"}' }] }
          : { text: 'all good', thinking: '', toolCalls: [] };
      },
      modelId: 'test',
      messages: [{ role: 'user', text: 'go' }],
      tools: [writeTool],
      permissionMode: 'allow-all',
      ask: async () => 'allow',
      onFileWrite: () => undefined,
      verify: async () => {
        verified += 1;
        return null;
      },
    });
    expect(verified).toBe(1);
    expect(result.text).toBe('all good');
  });

  it('treats a verifier that throws as unavailable', async () => {
    let turn = 0;
    const result = await runAgent({
      model: async () => {
        turn += 1;
        return turn === 1
          ? { text: '', thinking: '', toolCalls: [{ id: 'c1', name: 'write_file', arguments: '{"path":"a.ts"}' }] }
          : { text: 'fine', thinking: '', toolCalls: [] };
      },
      modelId: 'test',
      messages: [{ role: 'user', text: 'go' }],
      tools: [writeTool],
      permissionMode: 'allow-all',
      ask: async () => 'allow',
      verify: async () => {
        throw new Error('no container');
      },
    });
    expect(result.text).toBe('fine');
  });
});

describe('allow-always rules in the loop', () => {
  it('does not ask again when the rule key is already known', async () => {
    let turn = 0;
    let asked = 0;
    await runAgent({
      model: async () => {
        turn += 1;
        return turn === 1
          ? { text: '', thinking: '', toolCalls: [{ id: 'c1', name: 'write_file', arguments: '{"path":"a.ts"}' }] }
          : { text: 'ok', thinking: '', toolCalls: [] };
      },
      modelId: 'test',
      messages: [{ role: 'user', text: 'go' }],
      tools: [writeTool],
      permissionMode: 'risky',
      allowedRules: new Set(['write_file:a.ts']),
      ask: async () => {
        asked += 1;
        return 'allow';
      },
    });
    expect(asked).toBe(0);
  });
});
