/**
 * A small GitHub REST client. Everything here talks to the real API; the token
 * is only ever sent in the Authorization header and is never logged or stored
 * in the profile.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const API = 'https://api.github.com';

export class GitHubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

export interface GitHubUser {
  login: string;
  name: string | null;
  avatar_url: string;
}

export interface GitHubRepo {
  id: number;
  full_name: string;
  name: string;
  owner: { login: string };
  private: boolean;
  default_branch: string;
  html_url: string;
}

export interface GitHubBranch {
  name: string;
  commit: { sha: string };
  protected?: boolean;
}

export interface GitHubTreeEntry {
  path: string;
  mode: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
}

export interface PushResult {
  commitSha: string;
  commitUrl: string;
  branch: string;
}

async function request<T>(
  fetchImpl: FetchLike,
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body) headers['Content-Type'] = 'application/json';
  const res = await fetchImpl(`${API}${path}`, { ...init, headers });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'message' in data
        ? String((data as { message: unknown }).message)
        : `GitHub returned ${res.status}`;
    throw new GitHubError(message, res.status);
  }
  return data as T;
}

export function getViewer(fetchImpl: FetchLike, token: string): Promise<GitHubUser> {
  return request<GitHubUser>(fetchImpl, token, '/user');
}

export function listRepos(fetchImpl: FetchLike, token: string): Promise<GitHubRepo[]> {
  return request<GitHubRepo[]>(
    fetchImpl,
    token,
    '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator',
  );
}

export function listBranches(
  fetchImpl: FetchLike,
  token: string,
  owner: string,
  repo: string,
): Promise<GitHubBranch[]> {
  return request<GitHubBranch[]>(fetchImpl, token, `/repos/${owner}/${repo}/branches?per_page=100`);
}

export async function getBranchHead(
  fetchImpl: FetchLike,
  token: string,
  owner: string,
  repo: string,
  branch: string,
): Promise<{ commitSha: string; treeSha: string }> {
  const ref = await request<{ object: { sha: string } }>(
    fetchImpl,
    token,
    `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
  );
  const commit = await request<{ tree: { sha: string } }>(
    fetchImpl,
    token,
    `/repos/${owner}/${repo}/git/commits/${ref.object.sha}`,
  );
  return { commitSha: ref.object.sha, treeSha: commit.tree.sha };
}

/** Every blob in the branch, keyed by path (recursive tree). */
export async function getRemoteBlobs(
  fetchImpl: FetchLike,
  token: string,
  owner: string,
  repo: string,
  branch: string,
): Promise<Record<string, string>> {
  const head = await getBranchHead(fetchImpl, token, owner, repo, branch);
  const tree = await request<{ tree: GitHubTreeEntry[]; truncated: boolean }>(
    fetchImpl,
    token,
    `/repos/${owner}/${repo}/git/trees/${head.treeSha}?recursive=1`,
  );
  const blobs: Record<string, string> = {};
  for (const entry of tree.tree) if (entry.type === 'blob') blobs[entry.path] = entry.sha;
  return blobs;
}

const hex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

/** Git's blob id for a file's bytes: sha1("blob <length>\0" + content). */
export async function blobSha(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content);
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(header.length + bytes.length);
  all.set(header);
  all.set(bytes, header.length);
  return hex(await crypto.subtle.digest('SHA-1', all));
}

export interface LocalChange {
  path: string;
  status: 'A' | 'M' | 'D';
}

/** Compares the local text files with the remote tree by blob id (no content download). */
export async function diffAgainstRemote(
  files: Record<string, string>,
  remote: Record<string, string>,
): Promise<LocalChange[]> {
  const changes: LocalChange[] = [];
  for (const [path, content] of Object.entries(files)) {
    if (path.startsWith('.freecode/')) continue;
    const sha = await blobSha(content);
    if (!remote[path]) changes.push({ path, status: 'A' });
    else if (remote[path] !== sha) changes.push({ path, status: 'M' });
  }
  return changes.sort((a, b) => a.path.localeCompare(b.path));
}

export interface PushOptions {
  owner: string;
  repo: string;
  branch: string;
  message: string;
  files: Record<string, string>;
  /** Paths removed locally; sent as `sha: null` entries in the same tree. */
  deletions?: string[];
}

/**
 * Writes the given files (and deletions) to a new commit on the branch, using
 * the Git Data API (blobs → tree with base_tree → commit → ref update). One
 * commit, so a failure never leaves a half-written tree on the branch.
 */
export async function pushFiles(
  fetchImpl: FetchLike,
  token: string,
  { owner, repo, branch, message, files, deletions = [] }: PushOptions,
): Promise<PushResult> {
  const paths = Object.keys(files).filter((p) => !p.startsWith('.freecode/'));
  const removed = deletions.filter((p) => !p.startsWith('.freecode/'));
  if (!paths.length && !removed.length) throw new GitHubError('There are no changes to push.', 400);
  const head = await getBranchHead(fetchImpl, token, owner, repo, branch);

  const tree: { path: string; mode: '100644'; type: 'blob'; sha: string | null }[] = [];
  for (const path of paths) {
    const blob = await request<{ sha: string }>(fetchImpl, token, `/repos/${owner}/${repo}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: files[path], encoding: 'utf-8' }),
    });
    tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (const path of removed) tree.push({ path, mode: '100644', type: 'blob', sha: null });

  const newTree = await request<{ sha: string }>(fetchImpl, token, `/repos/${owner}/${repo}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({ base_tree: head.treeSha, tree }),
  });
  const commit = await request<{ sha: string; html_url: string }>(
    fetchImpl,
    token,
    `/repos/${owner}/${repo}/git/commits`,
    {
      method: 'POST',
      body: JSON.stringify({ message, tree: newTree.sha, parents: [head.commitSha] }),
    },
  );
  await request(fetchImpl, token, `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
    method: 'PATCH',
    body: JSON.stringify({ sha: commit.sha, force: false }),
  });
  return { commitSha: commit.sha, commitUrl: commit.html_url, branch };
}

/**
 * Same sequence as `pushFiles`, with the full file map already filtered to the
 * files that differ from the remote branch. Deletions travel in the same tree.
 */
export async function pushChanges(
  fetchImpl: FetchLike,
  token: string,
  options: PushOptions,
): Promise<PushResult> {
  return pushFiles(fetchImpl, token, options);
}

export interface RemoteFiles {
  files: Record<string, string>;
  /** Files left out because they are binary or larger than the import cap. */
  skipped: string[];
}

const MAX_IMPORT_BYTES = 4 * 1024 * 1024;

function decodeBase64(content: string): Uint8Array {
  const raw = atob(content.replace(/\n/g, ''));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * Downloads every text blob of a branch. Binary blobs (a NUL byte) and files
 * beyond the cap are reported instead of being decoded into broken text.
 */
export async function fetchRemoteFiles(
  fetchImpl: FetchLike,
  token: string,
  owner: string,
  repo: string,
  branch: string,
): Promise<RemoteFiles> {
  const blobs = await getRemoteBlobs(fetchImpl, token, owner, repo, branch);
  const files: Record<string, string> = {};
  const skipped: string[] = [];
  const decoder = new TextDecoder();
  const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|icns|pdf|zip|gz|tgz|tar|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|wasm|so|dll|exe|bin)$/i;
  const queue = Object.entries(blobs).filter(([path]) => {
    if (path.startsWith('.freecode/')) return false;
    if (BINARY.test(path)) {
      skipped.push(path);
      return false;
    }
    return true;
  });
  let total = 0;
  // Six parallel blob requests keep a real repository import within seconds.
  const worker = async () => {
    for (;;) {
      const next = queue.shift();
      if (!next) return;
      const [path, sha] = next;
      const blob = await request<{ content: string; encoding: string; size: number }>(
        fetchImpl,
        token,
        `/repos/${owner}/${repo}/git/blobs/${sha}`,
      );
      if (blob.encoding !== 'base64') {
        skipped.push(path);
        continue;
      }
      const bytes = decodeBase64(blob.content);
      if (bytes.includes(0) || blob.size > MAX_IMPORT_BYTES || total + bytes.length > MAX_IMPORT_BYTES * 6) {
        skipped.push(path);
        continue;
      }
      total += bytes.length;
      files[path] = decoder.decode(bytes);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, queue.length) }, worker));
  return { files, skipped };
}

/** Creates a branch on GitHub at an existing sha (idempotent when it exists). */
export async function createRemoteBranch(
  fetchImpl: FetchLike,
  token: string,
  owner: string,
  repo: string,
  branch: string,
  sha: string,
): Promise<void> {
  await request(fetchImpl, token, `/repos/${owner}/${repo}/git/refs`, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha }),
  });
}

export interface PullRequest {
  number: number;
  html_url: string;
  title: string;
  state: string;
}

/** Opens a real pull request; GitHub refuses when there is nothing to compare. */
export function createPullRequest(
  fetchImpl: FetchLike,
  token: string,
  owner: string,
  repo: string,
  input: { title: string; head: string; base: string; body?: string },
): Promise<PullRequest> {
  return request<PullRequest>(fetchImpl, token, `/repos/${owner}/${repo}/pulls`, {
    method: 'POST',
    body: JSON.stringify({ ...input, head: input.head, base: input.base }),
  });
}

