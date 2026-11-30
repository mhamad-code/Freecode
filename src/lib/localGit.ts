import { blobSha } from './github';

/**
 * A real, content-addressed git store that lives in the browser. Blobs are
 * SHA-1 of their bytes, trees are SHA-1 of `100644 blob <sha>\t<path>` lines,
 * and commits point at a tree and their parents — the same shapes the remote
 * GitHub API expects, so a local history explains exactly what will be pushed.
 */

export interface GitCommitRecord {
  sha: string;
  message: string;
  author: string;
  at: number;
  tree: string;
  parents: string[];
}

export interface GitRepo {
  /** Current branch and the commit it points at (null before the first commit). */
  head: string | null;
  branch: string;
  branches: Record<string, string | null>;
  commits: Record<string, GitCommitRecord>;
  /** Commit shas, newest first. */
  order: string[];
  /** blob sha → text content. */
  blobs: Record<string, string>;
  /** tree sha → (path → blob sha). */
  trees: Record<string, Record<string, string>>;
  /** Remote commit the branch was imported from / last pulled, for ahead counts. */
  base: string | null;
}

export const emptyRepo = (): GitRepo => ({
  head: null,
  branch: 'main',
  branches: { main: null },
  commits: {},
  order: [],
  blobs: {},
  trees: {},
  base: null,
});

const encoder = new TextEncoder();

export function sha1Hex(text: string): Promise<string> {
  return crypto.subtle.digest('SHA-1', encoder.encode(text) as unknown as BufferSource).then((digest) =>
    Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(''),
  );
}

const objectId = async (type: 'tree' | 'commit', body: string): Promise<string> => {
  const bytes = encoder.encode(body);
  const header = encoder.encode(`${type} ${bytes.length}\0`);
  const all = new Uint8Array(header.length + bytes.length);
  all.set(header);
  all.set(bytes, header.length);
  const digest = await crypto.subtle.digest('SHA-1', all as unknown as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

/** Git's tree object id for an already-built path → blob map. */
function treeBody(entries: Record<string, string>): string {
  return Object.keys(entries)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((path) => `100644 blob ${entries[path]}\t${path}\n`)
    .join('');
}

export async function treeId(entries: Record<string, string>): Promise<string> {
  return objectId('tree', treeBody(entries));
}

export interface CommitInput {
  message: string;
  author?: string;
  at?: number;
}

export interface CommitOutput {
  repo: GitRepo;
  commit: GitCommitRecord;
}

/** Writes every given file into a new commit on the current branch. */
export async function commitFiles(
  repo: GitRepo,
  files: Record<string, string>,
  { message, author = 'You', at = Date.now() }: CommitInput,
): Promise<CommitOutput> {
  const blobs = { ...repo.blobs };
  const entries: Record<string, string> = {};
  for (const path of Object.keys(files).sort()) {
    if (path.startsWith('.freecode/')) continue;
    const sha = await blobSha(files[path]);
    blobs[sha] = files[path];
    entries[path] = sha;
  }
  const tree = await treeId(entries);
  const trees = { ...repo.trees, [tree]: entries };
  const parents = repo.head ? [repo.head] : [];
  const body =
    `tree ${tree}\n` +
    parents.map((parent) => `parent ${parent}\n`).join('') +
    `author ${author} <you@freecode.local> ${at} +0000\n` +
    `committer ${author} <you@freecode.local> ${at} +0000\n` +
    `\n${message}\n`;
  const sha = await objectId('commit', body);
  const commit: GitCommitRecord = { sha, message, author, at, tree, parents };
  return {
    repo: {
      ...repo,
      blobs,
      trees,
      head: sha,
      commits: { ...repo.commits, [sha]: commit },
      order: [sha, ...repo.order],
      branches: { ...repo.branches, [repo.branch]: sha },
    },
    commit,
  };
}

/** Path → content of the commit a branch points at (empty before the first commit). */
export function treeContents(repo: GitRepo, tree: string | undefined): Record<string, string> {
  if (!tree) return {};
  const entries = repo.trees[tree];
  if (!entries) return {};
  const out: Record<string, string> = {};
  for (const [path, sha] of Object.entries(entries)) {
    const content = repo.blobs[sha];
    if (content !== undefined) out[path] = content;
  }
  return out;
}

export function headTree(repo: GitRepo): string | undefined {
  return repo.head ? repo.commits[repo.head]?.tree : undefined;
}

export function headContents(repo: GitRepo): Record<string, string> {
  return treeContents(repo, headTree(repo));
}

export function branchContents(repo: GitRepo, branch: string): Record<string, string> {
  const sha = repo.branches[branch];
  return treeContents(repo, sha ? repo.commits[sha]?.tree : undefined);
}

export type FileStatus = 'A' | 'M' | 'D';

export interface StatusEntry {
  path: string;
  status: FileStatus;
  staged: boolean;
}

/**
 * Working tree status against HEAD. `text` is the newer side of a modification
 * or the only side of an addition/deletion.
 */
export function statusEntries(repo: GitRepo, files: Record<string, string>): StatusEntry[] {
  const head = headContents(repo);
  const paths = new Set([...Object.keys(head), ...Object.keys(files)]);
  const out: StatusEntry[] = [];
  for (const path of paths) {
    if (path.startsWith('.freecode/')) continue;
    const before = head[path];
    const after = files[path];
    if (before === after) continue;
    out.push({ path, status: before === undefined ? 'A' : after === undefined ? 'D' : 'M', staged: false });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** How many local commits sit on top of the imported/pulled remote commit. */
export function aheadCount(repo: GitRepo): number {
  if (!repo.base) return repo.order.length;
  const index = repo.order.indexOf(repo.base);
  return index < 0 ? repo.order.length : index;
}

/** The commit history of the current branch, newest first. */
export function branchLog(repo: GitRepo, limit = 50): GitCommitRecord[] {
  const seen = new Set<string>();
  const out: GitCommitRecord[] = [];
  let sha: string | undefined = repo.head ?? undefined;
  while (sha && !seen.has(sha) && out.length < limit) {
    seen.add(sha);
    const commit: GitCommitRecord | undefined = repo.commits[sha];
    if (!commit) break;
    out.push(commit);
    sha = commit.parents[0];
  }
  return out;
}

/** True when the working files differ from HEAD, so a checkout would lose work. */
export function isDirty(repo: GitRepo, files: Record<string, string>): boolean {
  return statusEntries(repo, files).length > 0;
}
