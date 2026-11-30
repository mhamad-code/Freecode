import type { DiffLine } from './types';

/**
 * Line diff with hunks, used by the Changes panel and by the agent's git
 * tools. Everything here is pure: a hunk knows both sides, so accepting or
 * rejecting it is a matter of picking which side to write back.
 */

export interface TextHunk {
  id: string;
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
  /** Lines of the `before` side covered by this hunk (context + deletions). */
  oldSide: string[];
  /** Lines of the `after` side covered by this hunk (context + additions). */
  newSide: string[];
}

const CONTEXT = 3;
/** Above this many line pairs the LCS table is skipped and the file is one hunk. */
const MAX_LCS_CELLS = 4_000_000;

const splitLines = (text: string): string[] => (text === '' ? [] : text.split('\n'));

type Op = { type: 'ctx' | 'add' | 'del'; text: string };

/** Longest-common-subsequence line diff; deterministic for equal inputs. */
function lineOps(before: string[], after: string[]): Op[] | null {
  const n = before.length;
  const m = after.length;
  if (n * m > MAX_LCS_CELLS) return null;
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        before[i] === after[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      ops.push({ type: 'ctx', text: before[i] });
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      ops.push({ type: 'del', text: before[i] });
      i++;
    } else {
      ops.push({ type: 'add', text: after[j] });
      j++;
    }
  }
  while (i < n) ops.push({ type: 'del', text: before[i++] });
  while (j < m) ops.push({ type: 'add', text: after[j++] });
  return ops;
}

function singleHunk(before: string[], after: string[]): TextHunk {
  const lines: DiffLine[] = [
    ...before.map((text, i) => ({ type: 'del' as const, text, oldNo: i + 1 })),
    ...after.map((text, i) => ({ type: 'add' as const, text, newNo: i + 1 })),
  ];
  return {
    id: `0-0-${before.length}-${after.length}`,
    header: `@@ -1,${before.length} +1,${after.length} @@`,
    oldStart: 1,
    oldCount: before.length,
    newStart: 1,
    newCount: after.length,
    lines,
    oldSide: before,
    newSide: after,
  };
}

/** Unified hunks for `before` → `after`, with three lines of context. */
export function diffHunks(before: string, after: string): TextHunk[] {
  if (before === after) return [];
  const a = splitLines(before);
  const b = splitLines(after);
  const ops = lineOps(a, b);
  if (!ops) return [singleHunk(a, b)];

  // Index of every changed op, then merge nearby changes into one hunk.
  const changes: number[] = [];
  ops.forEach((op, index) => {
    if (op.type !== 'ctx') changes.push(index);
  });
  if (!changes.length) return [];

  const groups: [number, number][] = [];
  let start = Math.max(0, changes[0] - CONTEXT);
  let end = Math.min(ops.length, changes[0] + CONTEXT + 1);
  for (const index of changes.slice(1)) {
    const nextStart = Math.max(0, index - CONTEXT);
    const nextEnd = Math.min(ops.length, index + CONTEXT + 1);
    if (nextStart <= end) end = Math.max(end, nextEnd);
    else {
      groups.push([start, end]);
      start = nextStart;
      end = nextEnd;
    }
  }
  groups.push([start, end]);

  let oldNo = 1;
  let newNo = 1;
  const hunks: TextHunk[] = [];
  let cursor = 0;
  for (const [from, to] of groups) {
    // Line numbers at the start of the group.
    for (; cursor < from; cursor++) {
      if (ops[cursor].type !== 'add') oldNo++;
      if (ops[cursor].type !== 'del') newNo++;
    }
    const oldStart = oldNo;
    const newStart = newNo;
    const lines: DiffLine[] = [];
    const oldSide: string[] = [];
    const newSide: string[] = [];
    for (let k = from; k < to; k++) {
      const op = ops[k];
      if (op.type === 'ctx') {
        lines.push({ type: 'ctx', text: op.text, oldNo, newNo });
        oldSide.push(op.text);
        newSide.push(op.text);
        oldNo++;
        newNo++;
      } else if (op.type === 'del') {
        lines.push({ type: 'del', text: op.text, oldNo });
        oldSide.push(op.text);
        oldNo++;
      } else {
        lines.push({ type: 'add', text: op.text, newNo });
        newSide.push(op.text);
        newNo++;
      }
      cursor = k + 1;
    }
    const oldCount = oldSide.length;
    const newCount = newSide.length;
    hunks.push({
      id: `${oldStart}-${newStart}-${oldCount}-${newCount}`,
      header: `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`,
      oldStart,
      oldCount,
      newStart,
      newCount,
      lines,
      oldSide,
      newSide,
    });
  }
  return hunks;
}

/** Rebuilds a text choosing, per hunk, whether the change is applied. */
export function applyHunks(
  before: string,
  hunks: TextHunk[],
  selected: (hunk: TextHunk) => boolean,
): string {
  const base = splitLines(before);
  const out: string[] = [];
  let cursor = 0;
  for (const hunk of hunks) {
    const start = hunk.oldStart - 1;
    if (start > cursor) out.push(...base.slice(cursor, start));
    if (selected(hunk)) out.push(...hunk.newSide);
    else out.push(...hunk.oldSide);
    cursor = Math.max(cursor, start + hunk.oldCount);
  }
  out.push(...base.slice(cursor));
  return out.join('\n');
}

/** `git diff`-style patch for the agent, capped so a huge file stays readable. */
export function unifiedPatch(
  path: string,
  before: string,
  after: string,
  maxLines = 400,
): string {
  const hunks = diffHunks(before, after);
  if (!hunks.length) return '';
  const out = [`diff --git a/${path} b/${path}`];
  if (before === '') out.push('new file mode 100644');
  if (after === '') out.push('deleted file mode 100644');
  out.push(`--- ${before === '' ? '/dev/null' : `a/${path}`}`, `+++ ${after === '' ? '/dev/null' : `b/${path}`}`);
  for (const hunk of hunks) {
    out.push(hunk.header);
    for (const line of hunk.lines) {
      out.push(`${line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '}${line.text}`);
      if (out.length >= maxLines) {
        out.push('… diff truncated');
        return out.join('\n');
      }
    }
  }
  return out.join('\n');
}

/** Additions/deletions for a diff, counted from hunk lines. */
export function diffStats(hunks: { lines: DiffLine[] }[]): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      if (line.type === 'add') additions++;
      else if (line.type === 'del') deletions++;
    }
  }
  return { additions, deletions };
}
