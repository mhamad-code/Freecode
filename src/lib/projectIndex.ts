import { openProfileDb } from '../storage/db';
import { PROFILE_ID } from './profile';

/**
 * A light, regex-based index of the project: paths, exported symbols and
 * imports. It is cheap enough to rebuild on every write and is persisted in
 * the existing `meta` store, so no schema change and no parser dependency.
 */

export interface IndexedSymbol {
  name: string;
  kind: 'const' | 'function' | 'class' | 'interface' | 'type' | 'enum' | 'var';
  line: number;
}

export interface IndexedFile {
  path: string;
  symbols: IndexedSymbol[];
  imports: string[];
}

export interface ProjectIndex {
  at: number;
  files: Record<string, IndexedFile>;
}

export interface SymbolHit {
  path: string;
  name: string;
  kind: IndexedSymbol['kind'];
  line: number;
}

const META_STORE = 'meta';
const INDEX_KEY = (sessionId: string) => `projectIndex:${sessionId}`;
const MAX_FILE_BYTES = 200_000;

const DECLARATION =
  /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(const|let|var|function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/;
const IMPORT_FROM = /\bfrom\s+['"]([^'"]+)['"]/;
const REQUIRE = /\brequire\(\s*['"]([^'"]+)['"]\s*\)/;

function fileSymbols(path: string, text: string): IndexedFile {
  const symbols: IndexedSymbol[] = [];
  const imports = new Set<string>();
  if (text.length <= MAX_FILE_BYTES) {
    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const declaration = DECLARATION.exec(line);
      if (declaration) {
        const kind = declaration[1] === 'let' ? 'var' : (declaration[1] as IndexedSymbol['kind']);
        symbols.push({ name: declaration[2], kind, line: index + 1 });
      }
      const from = IMPORT_FROM.exec(line);
      if (from) imports.add(from[1]);
      const required = REQUIRE.exec(line);
      if (required) imports.add(required[1]);
    }
  }
  return { path, symbols, imports: [...imports] };
}

export function buildIndex(files: Record<string, string>, now = Date.now()): ProjectIndex {
  const index: ProjectIndex = { at: now, files: {} };
  for (const [path, contents] of Object.entries(files)) {
    index.files[path] = fileSymbols(path, contents);
  }
  return index;
}

/** Recomputes one file; the rest of the index is untouched. */
export function updateIndex(index: ProjectIndex, path: string, contents: string): ProjectIndex {
  return {
    at: Date.now(),
    files: { ...index.files, [path]: fileSymbols(path, contents) },
  };
}

export function removeFromIndex(index: ProjectIndex, path: string): ProjectIndex {
  if (!(path in index.files)) return index;
  const files = { ...index.files };
  delete files[path];
  return { at: Date.now(), files };
}

/** Case-insensitive: exact name, then prefix, then substring. */
export function findSymbols(index: ProjectIndex, query: string, limit = 30): SymbolHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const scored: { hit: SymbolHit; score: number }[] = [];
  for (const file of Object.values(index.files)) {
    for (const symbol of file.symbols) {
      const name = symbol.name.toLowerCase();
      const at = name.indexOf(needle);
      if (at === -1) continue;
      const score = name === needle ? 0 : at === 0 ? 1 : 2;
      scored.push({
        hit: { path: file.path, name: symbol.name, kind: symbol.kind, line: symbol.line },
        score,
      });
    }
  }
  return scored
    .sort((a, b) => a.score - b.score || a.hit.path.localeCompare(b.hit.path) || a.hit.line - b.hit.line)
    .slice(0, limit)
    .map((entry) => entry.hit);
}

/** Files whose imports point at `path` (a rough "who uses this" lookup). */
export function importersOf(index: ProjectIndex, path: string): string[] {
  const stem = path.replace(/\.[^.]+$/, '');
  const base = stem.split('/').pop() ?? stem;
  const matches = (entry: string): boolean => {
    const relative = entry.replace(/^\.\//, '');
    return (
      entry === path ||
      relative === stem ||
      relative === base ||
      relative.endsWith(`/${base}`) ||
      relative.endsWith(`/${stem}`)
    );
  };
  return Object.values(index.files)
    .filter((file) => file.imports.some(matches))
    .map((file) => file.path)
    .sort();
}

const cache = new Map<string, ProjectIndex>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function getIndex(sessionId: string): ProjectIndex | undefined {
  return cache.get(sessionId);
}

export function setIndex(sessionId: string, index: ProjectIndex): void {
  cache.set(sessionId, index);
}

/** Builds the index on first use, then keeps the cached one. */
export function ensureIndex(
  sessionId: string,
  files: Record<string, string>,
): ProjectIndex {
  const existing = cache.get(sessionId);
  if (existing) return existing;
  const index = buildIndex(files);
  cache.set(sessionId, index);
  return index;
}

/** Called from the file write path: one file is re-indexed, then persisted. */
export function recordWrite(sessionId: string, path: string, contents: string): void {
  const existing = cache.get(sessionId);
  if (!existing) return;
  cache.set(sessionId, updateIndex(existing, path, contents));
  scheduleSave(sessionId);
}

export function recordRemove(sessionId: string, path: string): void {
  const existing = cache.get(sessionId);
  if (!existing) return;
  cache.set(sessionId, removeFromIndex(existing, path));
  scheduleSave(sessionId);
}

function scheduleSave(sessionId: string): void {
  if (typeof indexedDB === 'undefined') return;
  const pending = saveTimers.get(sessionId);
  if (pending) clearTimeout(pending);
  saveTimers.set(
    sessionId,
    setTimeout(() => {
      saveTimers.delete(sessionId);
      void saveIndex(sessionId, cache.get(sessionId));
    }, 1000),
  );
}

export async function saveIndex(sessionId: string, index: ProjectIndex | undefined): Promise<void> {
  if (!index || typeof indexedDB === 'undefined') return;
  try {
    const db = await openProfileDb(PROFILE_ID);
    await db.put(META_STORE, index, INDEX_KEY(sessionId));
  } catch {
    // the index is an optimisation; losing it only costs one rebuild
  }
}

export async function loadIndex(sessionId: string): Promise<ProjectIndex | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  try {
    const db = await openProfileDb(PROFILE_ID);
    const stored = (await db.get(META_STORE, INDEX_KEY(sessionId))) as ProjectIndex | undefined;
    if (!stored || typeof stored !== 'object' || !stored.files) return undefined;
    cache.set(sessionId, stored);
    return stored;
  } catch {
    return undefined;
  }
}

export function clearIndexes(): void {
  cache.clear();
  for (const timer of saveTimers.values()) clearTimeout(timer);
  saveTimers.clear();
}
