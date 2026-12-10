import { describe, expect, it } from 'vitest';
import type { ProjectFS } from '../../../storage/projectFs';
import { WriteGuard } from '../tools/edit';
import { multiEditTool, readFileTool, writeFileTool } from '../tools/fs';
import { applyFilePatch, applyPatchTool, parsePatch } from '../tools/patch';
import { makeSubagentTools, runSubagent } from '../subagents';
import type { AgentTool } from '../loop';

/** Minimal ProjectFS for the tool tests; only text files exist here. */
function memoryFs(initial: Record<string, string> = {}): ProjectFS {
  const files = new Map<string, Uint8Array>(
    Object.entries(initial).map(([path, text]) => [path, new TextEncoder().encode(text)]),
  );
  const stat = (path: string) => {
    const bytes = files.get(path);
    return bytes ? { path, type: 'file' as const, size: bytes.length, mtime: 0 } : undefined;
  };
  return {
    list: async (dir) =>
      [...files.keys()]
        .filter((path) => path.startsWith(dir) && !path.slice(dir.length).includes('/'))
        .map((path) => stat(path)!),
    read: async (path) => {
      const found = files.get(path);
      if (!found) throw new Error(`ENOENT: ${path}`);
      return found;
    },
    write: async (path, data) => {
      files.set(path, typeof data === 'string' ? new TextEncoder().encode(data) : data);
    },
    remove: async (path) => {
      files.delete(path);
    },
    mkdir: async () => undefined,
    stat: async (path) => stat(path),
    walk: async () => [...files.keys()].map((path) => stat(path)!),
    snapshot: async () => Object.fromEntries([...files.keys()].map((path) => [path, 'hash'])),
    usage: async () => ({ bytes: 0, files: files.size }),
  };
}

const textOf = async (fs: ProjectFS, path: string) => new TextDecoder().decode(await fs.read(path));

describe('read_file line numbers', () => {
  it('prefixes each line with its number and honours offset/limit', async () => {
    const fs = memoryFs({ 'a.ts': 'one\ntwo\nthree\nfour' });
    const result = await readFileTool({ fs, guard: new WriteGuard() }, 'a.ts', 2, 2);
    expect(result.text).toBe('2\ttwo\n3\tthree');
    expect(result.totalLines).toBe(4);
    expect(result.truncated).toBe(true);
  });

  it('keeps the guard hashing real content, so a write after a read is allowed', async () => {
    const fs = memoryFs({ 'a.ts': 'one\ntwo\n' });
    const guard = new WriteGuard();
    const io = { fs, guard };
    await readFileTool(io, 'a.ts', 1, 10);
    const written = await writeFileTool(io, 'a.ts', 'one\ntwo\nthree\n');
    expect(written.sha).toBeTruthy();
    expect(await textOf(fs, 'a.ts')).toBe('one\ntwo\nthree\n');
  });
});

describe('multi_edit', () => {
  it('applies every edit in order', async () => {
    const fs = memoryFs({ 'a.ts': 'const a = 1;\nconst b = 2;\n' });
    const guard = new WriteGuard();
    const io = { fs, guard };
    await readFileTool(io, 'a.ts');
    const result = await multiEditTool(io, 'a.ts', [
      { old_str: 'const a = 1;', new_str: 'const a = 10;' },
      { old_str: 'const b = 2;', new_str: 'const b = 20;' },
    ]);
    expect(result.applied).toBe(2);
    expect(await textOf(fs, 'a.ts')).toBe('const a = 10;\nconst b = 20;\n');
  });

  it('writes nothing when one edit fails', async () => {
    const fs = memoryFs({ 'a.ts': 'const a = 1;\n' });
    const guard = new WriteGuard();
    const io = { fs, guard };
    await readFileTool(io, 'a.ts');
    await expect(
      multiEditTool(io, 'a.ts', [
        { old_str: 'const a = 1;', new_str: 'const a = 2;' },
        { old_str: 'not here', new_str: 'x' },
      ]),
    ).rejects.toThrow(/Edit 2 of 2 failed/);
    expect(await textOf(fs, 'a.ts')).toBe('const a = 1;\n');
  });
});

describe('apply_patch', () => {
  const diff = [
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -1,3 +1,3 @@',
    ' one',
    '-two',
    '+TWO',
    ' three',
  ].join('\n');

  it('parses a unified diff and applies it', () => {
    const [file] = parsePatch(diff);
    expect(file.path).toBe('a.ts');
    expect(applyFilePatch('one\ntwo\nthree\n', file)).toBe('one\nTWO\nthree\n');
  });

  it('rejects a mismatched context line', () => {
    const [file] = parsePatch(diff);
    expect(() => applyFilePatch('one\nnope\nthree\n', file)).toThrow(/context mismatch/);
  });

  it('writes every file or none at all', async () => {
    const fs = memoryFs({ 'a.ts': 'one\ntwo\nthree\n', 'b.ts': 'different\n' });
    const io = { fs, guard: new WriteGuard() };
    await readFileTool(io, 'a.ts');
    await readFileTool(io, 'b.ts');
    const both = `${diff}\n--- a/b.ts\n+++ b/b.ts\n@@ -1 +1 @@\n-different\n+changed\n`;
    const result = await applyPatchTool(io, both);
    expect(result.files).toEqual(['a.ts', 'b.ts']);
    expect(await textOf(fs, 'b.ts')).toBe('changed\n');

    await expect(
      applyPatchTool(io, `${diff}\n--- a/b.ts\n+++ b/b.ts\n@@ -1 +1 @@\n-missing\n+changed\n`),
    ).rejects.toThrow(/context mismatch/);
    expect(await textOf(fs, 'a.ts')).toBe('one\nTWO\nthree\n');
  });
});

describe('sub-agents', () => {
  const allTools: AgentTool[] = [
    { name: 'read_file', description: 'read', parameters: { type: 'object' }, risk: 'low', run: async () => 'file' },
    { name: 'grep', description: 'grep', parameters: { type: 'object' }, risk: 'low', run: async () => '[]' },
    {
      name: 'write_file',
      description: 'write',
      parameters: { type: 'object' },
      risk: 'medium',
      run: async () => 'written',
    },
  ];

  it('never gives a sub-agent the write or spawn tools', async () => {
    const seen: string[] = [];
    const tools = makeSubagentTools(
      {
        model: async (req) => {
          seen.push(...(req.tools ?? []).map((tool) => tool.name));
          return { text: 'found src/a.ts — the entry point', thinking: '', toolCalls: [] };
        },
        modelId: 'test',
        permissionMode: 'read-only',
        ask: async () => 'allow',
      },
      [...allTools, ...[]],
    );
    const spawn = tools.find((tool) => tool.name === 'spawn_agent');
    expect(spawn).toBeDefined();
    const text = await spawn!.run({ role: 'finder', task: 'find the entry point' }, {});
    expect(text).toContain('src/a.ts');
    expect(seen).toContain('read_file');
    expect(seen).not.toContain('write_file');
    expect(seen).not.toContain('spawn_agent');
  });

  it('tags forwarded events with the role', async () => {
    const events: { sub?: string }[] = [];
    await runSubagent(
      { role: 'planner', task: 'plan it' },
      {
        model: async () => ({
          text: '1. change a.ts',
          thinking: '',
          toolCalls: [{ id: 'c1', name: 'read_file', arguments: '{"path":"a.ts"}' }],
        }),
        modelId: 'test',
        permissionMode: 'read-only',
        ask: async () => 'allow',
        onEvent: (event) => events.push(event),
      },
      allTools,
    );
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.sub === 'planner')).toBe(true);
  });

  it('caps the returned text', async () => {
    const text = await runSubagent(
      { role: 'reviewer', task: 'review' },
      {
        model: async () => ({ text: 'x'.repeat(6000), thinking: '', toolCalls: [] }),
        modelId: 'test',
        permissionMode: 'read-only',
        ask: async () => 'allow',
      },
      allTools,
    );
    expect(text.length).toBeLessThan(4100);
    expect(text).toContain('truncated');
  });
});
