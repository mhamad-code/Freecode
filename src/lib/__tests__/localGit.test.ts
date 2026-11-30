import { describe, expect, it } from 'vitest';
import {
  aheadCount,
  branchContents,
  branchLog,
  commitFiles,
  emptyRepo,
  headContents,
  isDirty,
  sha1Hex,
  statusEntries,
  treeContents,
  treeId,
} from '../localGit';
import { blobSha } from '../github';

describe('local git', () => {
  it('writes git-shaped blobs, trees and commits', async () => {
    const { repo, commit } = await commitFiles(emptyRepo(), { 'a.txt': 'hello\n' }, {
      message: 'first',
      at: 1_700_000_000_000,
    });
    expect(Object.values(repo.blobs)).toEqual(['hello\n']);
    expect(repo.blobs[await blobSha('hello\n')]).toBe('hello\n');
    expect(commit.tree).toMatch(/^[0-9a-f]{40}$/);
    expect(commit.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(repo.head).toBe(commit.sha);
    expect(repo.branches.main).toBe(commit.sha);
    expect(commit.parents).toEqual([]);
    expect(headContents(repo)).toEqual({ 'a.txt': 'hello\n' });
  });

  it('chains commits through parents and the branch ref', async () => {
    const first = await commitFiles(emptyRepo(), { 'a.txt': 'one\n' }, { message: 'first' });
    const second = await commitFiles(first.repo, { 'a.txt': 'two\n', 'b.txt': 'new\n' }, {
      message: 'second',
    });
    expect(second.commit.parents).toEqual([first.commit.sha]);
    expect(second.repo.branches.main).toBe(second.commit.sha);
    expect(branchLog(second.repo).map((c) => c.message)).toEqual(['second', 'first']);
    expect(headContents(second.repo)).toEqual({ 'a.txt': 'two\n', 'b.txt': 'new\n' });
    // The old tree is still readable: nothing was overwritten.
    expect(treeContents(second.repo, first.commit.tree)).toEqual({ 'a.txt': 'one\n' });
  });

  it('reports added, modified and deleted files against HEAD', async () => {
    const { repo } = await commitFiles(emptyRepo(), { 'a.txt': 'one\n', 'b.txt': 'two\n' }, {
      message: 'base',
    });
    const status = statusEntries(repo, { 'a.txt': 'one!\n', 'c.txt': 'new\n' });
    expect(status).toEqual([
      { path: 'a.txt', status: 'M', staged: false },
      { path: 'b.txt', status: 'D', staged: false },
      { path: 'c.txt', status: 'A', staged: false },
    ]);
    expect(isDirty(repo, { 'a.txt': 'one\n', 'b.txt': 'two\n' })).toBe(false);
  });

  it('keeps every branch tree separate', async () => {
    const first = await commitFiles(emptyRepo(), { 'a.txt': 'main\n' }, { message: 'main' });
    const feature = {
      ...first.repo,
      branch: 'feature',
      branches: { ...first.repo.branches, feature: first.repo.head },
    };
    const onFeature = await commitFiles(feature, { 'a.txt': 'feature\n' }, { message: 'feature work' });
    expect(branchContents(onFeature.repo, 'main')).toEqual({ 'a.txt': 'main\n' });
    expect(branchContents(onFeature.repo, 'feature')).toEqual({ 'a.txt': 'feature\n' });
    expect(statusEntries(onFeature.repo, { 'a.txt': 'feature\n' })).toEqual([]);
  });

  it('counts commits after the imported remote base', async () => {
    const imported = await commitFiles(emptyRepo(), { 'a.txt': 'remote\n' }, { message: 'import' });
    const repo = { ...imported.repo, base: imported.commit.sha };
    expect(aheadCount(repo)).toBe(0);
    const local = await commitFiles(repo, { 'a.txt': 'local\n' }, { message: 'local' });
    expect(aheadCount(local.repo)).toBe(1);
  });

  it('produces stable object ids for the same tree', async () => {
    expect(await treeId({ 'b.txt': 'b', 'a.txt': 'a' })).toBe(await treeId({ 'a.txt': 'a', 'b.txt': 'b' }));
    expect(await sha1Hex('hello\n')).toBe('f572d396fae9206628714fb2ce00f72e94f2258f');
  });
});
