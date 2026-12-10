import { describe, expect, it } from 'vitest';
import { toolDetail, toolIcon, toolLabel } from '../toolDetail';

describe('tool details', () => {
  it('keeps the whole file a write_file call sent', () => {
    const detail = toolDetail('write_file', { path: 'index.html', content: '<h1>hi</h1>' });
    expect(detail).toEqual({ path: 'index.html', content: '<h1>hi</h1>' });
  });

  it('keeps both sides of an edit', () => {
    expect(toolDetail('edit_file', { path: 'a.ts', old_str: 'one', new_str: 'two' })).toEqual({
      path: 'a.ts',
      before: 'one',
      after: 'two',
    });
    expect(
      toolDetail('multi_edit', {
        path: 'a.ts',
        edits: [
          { old_str: 'a', new_str: 'b' },
          { old_str: 'c', new_str: 'd' },
        ],
      }),
    ).toEqual({ path: 'a.ts', before: 'a\nc', after: 'b\nd' });
  });

  it('keeps the patch text and the command', () => {
    expect(toolDetail('apply_patch', { patch: '--- a\n+++ b' }).content).toBe('--- a\n+++ b');
    expect(toolDetail('run_command', { command: 'npm run build' }).command).toBe('npm run build');
  });
});

describe('readable labels', () => {
  const label = (tool: string, args: Record<string, unknown>) =>
    toolLabel(tool, toolDetail(tool, args));

  it('names the target of each common tool', () => {
    expect(label('read_file', { path: 'src/App.tsx' })).toEqual({
      key: 'tool.read',
      target: 'src/App.tsx',
    });
    expect(label('write_file', { path: 'index.html' }).key).toBe('tool.wrote');
    expect(label('edit_file', { path: 'style.css' })).toEqual({
      key: 'tool.edited',
      target: 'style.css',
    });
    expect(label('run_command', { command: 'npm run build' })).toEqual({
      key: 'tool.ran',
      target: 'npm run build',
    });
    expect(label('preview_open', {})).toEqual({ key: 'tool.previewStarted', target: 'preview open' });
    expect(label('grep', { pattern: 'login' })).toEqual({
      key: 'tool.search',
      target: 'login',
    });
  });

  it('falls back to a readable name for an unknown tool', () => {
    expect(label('some_mcp_tool', {})).toEqual({
      key: 'tool.unknown',
      target: 'some mcp tool',
    });
  });

  it('keeps a label that is already human (demo actions)', () => {
    expect(label('Read', {})).toEqual({ key: 'tool.raw', target: 'Read' });
  });

  it('picks an icon family per tool', () => {
    expect(toolIcon('read_file')).toBe('read');
    expect(toolIcon('apply_patch')).toBe('edit');
    expect(toolIcon('grep')).toBe('search');
    expect(toolIcon('run_command')).toBe('run');
    expect(toolIcon('preview_reload')).toBe('preview');
    expect(toolIcon('git_commit')).toBe('git');
    expect(toolIcon('something_else')).toBe('generic');
  });
});
