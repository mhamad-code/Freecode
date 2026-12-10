import { decode, encode, safePath, sha256Hex } from '../../../storage/projectFs';
import type { ToolIO } from './fs';

/**
 * A small, strict `git apply` for the agent: one unified diff for one or more
 * files, validated against the real content before anything is written.
 */

export interface PatchLine {
  type: ' ' | '-' | '+';
  text: string;
}

export interface PatchHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: PatchLine[];
}

export interface FilePatch {
  path: string;
  hunks: PatchHunk[];
  create: boolean;
  remove: boolean;
}

export class PatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PatchError';
  }
}

const headerPath = (raw: string): string => {
  const value = raw.split('\t')[0].trim();
  if (value === '/dev/null') return '';
  return value.replace(/^[ab]\//, '');
};

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Parses a unified diff; throws on anything it cannot apply unambiguously. */
export function parsePatch(patch: string): FilePatch[] {
  const lines = patch.replace(/\r\n/g, '\n').split('\n');
  const files: FilePatch[] = [];
  let current: FilePatch | null = null;
  let hunk: PatchHunk | null = null;
  let oldPath = '';

  const close = () => {
    if (current && current.hunks.length) files.push(current);
    current = null;
    hunk = null;
  };

  for (const line of lines) {
    if (line.startsWith('--- ')) {
      close();
      oldPath = headerPath(line.slice(4));
      continue;
    }
    if (line.startsWith('+++ ')) {
      const path = headerPath(line.slice(4));
      const target = path || oldPath;
      if (!target) throw new PatchError('A patch section has no file path.');
      current = {
        path: target,
        hunks: [],
        create: oldPath === '',
        remove: path === '',
      };
      hunk = null;
      continue;
    }
    if (line.startsWith('diff --git') || line.startsWith('index ')) continue;
    if (line.startsWith('new file mode')) {
      if (current) current.create = true;
      continue;
    }
    if (line.startsWith('deleted file mode')) {
      if (current) current.remove = true;
      continue;
    }
    if (line.startsWith('@@')) {
      const match = HUNK.exec(line);
      if (!match || !current) throw new PatchError(`Bad hunk header: ${line}`);
      hunk = {
        oldStart: Number(match[1]),
        oldCount: match[2] === undefined ? 1 : Number(match[2]),
        newStart: Number(match[3]),
        newCount: match[4] === undefined ? 1 : Number(match[4]),
        lines: [],
      };
      current.hunks.push(hunk);
      continue;
    }
    if (line.startsWith('\\')) continue; // "\ No newline at end of file"
    if (!hunk) {
      if (!line.trim()) continue;
      throw new PatchError(`Unexpected line outside a hunk: ${line}`);
    }
    const marker = line[0];
    if (marker !== ' ' && marker !== '-' && marker !== '+') {
      if (!line.trim()) continue;
      throw new PatchError(`Unexpected line inside a hunk: ${line}`);
    }
    hunk.lines.push({ type: marker, text: line.slice(1) });
  }
  close();
  if (!files.length) throw new PatchError('No file changes found in the patch.');
  return files;
}

const splitLines = (text: string): string[] =>
  text === '' ? [] : text.replace(/\r\n/g, '\n').split('\n');

/** Applies one file's hunks; a mismatched context line is a hard error. */
export function applyFilePatch(before: string, file: FilePatch): string {
  const source = splitLines(before);
  const out: string[] = [];
  let cursor = 0;

  for (const hunk of file.hunks) {
    const start = Math.max(0, hunk.oldStart - 1);
    if (start < cursor) {
      throw new PatchError(`${file.path}: hunk at line ${hunk.oldStart} overlaps the previous one.`);
    }
    out.push(...source.slice(cursor, start));
    let index = start;
    for (const line of hunk.lines) {
      if (line.type === '+') {
        out.push(line.text);
        continue;
      }
      const actual = source[index];
      if (actual === undefined) {
        throw new PatchError(
          `${file.path}: expected "${line.text}" at line ${index + 1}, but the file ends there.`,
        );
      }
      if (actual !== line.text) {
        throw new PatchError(
          `${file.path}: context mismatch at line ${index + 1} — expected "${line.text}", found "${actual}".`,
        );
      }
      if (line.type === ' ') out.push(actual);
      index++;
    }
    cursor = index;
  }
  out.push(...source.slice(cursor));
  return out.join('\n');
}

/**
 * Reads every target, applies every hunk in memory, and only then writes. A
 * patch that fails anywhere leaves the project exactly as it was.
 */
export async function applyPatchTool(
  io: ToolIO,
  patch: string,
): Promise<{ files: string[]; summary: string }> {
  const parsed = parsePatch(patch);
  const staged: { path: string; content: string; remove: boolean }[] = [];

  for (const file of parsed) {
    const path = safePath(file.path);
    if (!path) throw new PatchError('A patch section has no file path.');
    const stat = await io.fs.stat(path);
    const exists = Boolean(stat && stat.type === 'file');
    const bytes = exists ? await io.fs.read(path) : new Uint8Array();
    if (exists) {
      const check = io.guard.check(path, await sha256Hex(bytes));
      if (!check.ok) throw new PatchError(`${path}: ${check.reason}`);
    }
    const before = exists ? decode(bytes) : '';
    if (file.remove) {
      if (!exists) throw new PatchError(`${path}: cannot delete a file that does not exist.`);
      staged.push({ path, content: '', remove: true });
      continue;
    }
    const content = applyFilePatch(before, file);
    staged.push({ path, content, remove: false });
  }

  const written: string[] = [];
  for (const item of staged) {
    if (item.remove) {
      await io.fs.remove(item.path);
      io.guard.markRead(item.path, '');
      written.push(item.path);
      continue;
    }
    const bytes = encode(item.content);
    await io.fs.write(item.path, bytes);
    io.guard.markRead(item.path, await sha256Hex(bytes));
    written.push(item.path);
  }

  return {
    files: written,
    summary: `Applied patch to ${written.length} file${written.length === 1 ? '' : 's'}: ${written.join(', ')}`,
  };
}
