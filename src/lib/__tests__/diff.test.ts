import { describe, expect, it } from 'vitest';
import { applyHunks, diffHunks, diffStats, unifiedPatch } from '../diff';

const text = (...lines: string[]) => lines.join('\n');

describe('line diff', () => {
  it('finds no hunk for identical text', () => {
    expect(diffHunks('a\nb\n', 'a\nb\n')).toEqual([]);
  });

  it('describes a modification with context and real line numbers', () => {
    const before = text('one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine');
    const after = text('one', 'two', 'three', 'four', 'FIVE', 'six', 'seven', 'eight', 'nine');
    const hunks = diffHunks(before, after);
    expect(hunks).toHaveLength(1);
    const [hunk] = hunks;
    expect(hunk.header).toBe('@@ -2,7 +2,7 @@');
    expect(hunk.oldStart).toBe(2);
    expect(hunk.oldCount).toBe(7);
    expect(hunk.lines.filter((l) => l.type === 'del').map((l) => l.text)).toEqual(['five']);
    expect(hunk.lines.filter((l) => l.type === 'add').map((l) => l.text)).toEqual(['FIVE']);
    expect(hunk.lines[0]).toMatchObject({ type: 'ctx', text: 'two', oldNo: 2, newNo: 2 });
  });

  it('splits changes farther apart than the context into separate hunks', () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');
    const after = before.replace('line 3', 'line three').replace('line 25', 'line twentyfive');
    const hunks = diffHunks(before, after);
    expect(hunks).toHaveLength(2);
    expect(hunks[0].id).not.toBe(hunks[1].id);
  });

  it('applies only the accepted hunks and keeps rejected ones out', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n');
    const after = before.replace('line 2', 'line two').replace('line 18', 'line eighteen');
    const hunks = diffHunks(before, after);
    expect(hunks).toHaveLength(2);
    expect(applyHunks(before, hunks, (h) => h.id === hunks[0].id)).toBe(
      before.replace('line 2', 'line two'),
    );
    expect(applyHunks(before, hunks, (h) => h.id !== hunks[0].id)).toBe(
      before.replace('line 18', 'line eighteen'),
    );
    expect(applyHunks(before, hunks, () => true)).toBe(after);
    expect(applyHunks(before, hunks, () => false)).toBe(before);
  });

  it('handles new and emptied files', () => {
    const added = diffHunks('', 'hello\nworld\n');
    expect(added[0].oldCount).toBe(0);
    expect(applyHunks('', added, () => true)).toBe('hello\nworld\n');
    const removed = diffHunks('hello\nworld\n', '');
    expect(removed[0].newCount).toBe(0);
    expect(applyHunks('hello\nworld\n', removed, () => false)).toBe('hello\nworld\n');
  });

  it('counts additions and deletions per hunk', () => {
    const hunks = diffHunks('a\nb\n', 'a\nc\nd\n');
    expect(diffStats(hunks)).toEqual({ additions: 2, deletions: 1 });
  });

  it('renders a git-style patch for the agent', () => {
    const patch = unifiedPatch('src/a.ts', 'const a = 1\n', 'const a = 2\n');
    expect(patch).toContain('diff --git a/src/a.ts b/src/a.ts');
    expect(patch).toContain('--- a/src/a.ts');
    expect(patch).toContain('+const a = 2');
    expect(patch).toContain('-const a = 1');
    expect(unifiedPatch('x', 'same', 'same')).toBe('');
  });
});
