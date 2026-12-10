import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
});

vi.mock('../projectBridge', () => ({
  removeProjectFiles: vi.fn(async () => 0),
  projectFsFor: vi.fn(),
}));

vi.mock('../../runtime/workspace', () => ({
  syncFile: vi.fn(async () => undefined),
  removeFile: vi.fn(async () => undefined),
  unloadWorkspace: vi.fn(async () => undefined),
}));

const { useStore } = await import('../../store');
const { attachDatabase, hydrateProfile, projectKey } = await import('../persist');
const { clearCheckpoints } = await import('../checkpoints');
const { unloadWorkspace } = await import('../../runtime/workspace');

type Db = import('../../storage/db').KeyValueDB;

/** A tiny KeyValueDB with real keys, so projects cannot overwrite each other. */
const fakeDb = (): Db => {
  const rows = new Map<string, unknown>();
  const key = (store: string, k?: unknown) => `${store}:${String(k ?? 'k')}`;
  return {
    async get(store, k) {
      return rows.get(key(store, k));
    },
    async put(store, value, k) {
      rows.set(key(store, k), value);
      return value;
    },
    async delete(store, k) {
      rows.delete(key(store, k));
    },
    async getAll(store) {
      return [...rows.entries()]
        .filter(([id]) => id.startsWith(`${store}:`))
        .map(([, value]) => value);
    },
    async getAllFromIndex() {
      return [];
    },
    async clear(store) {
      for (const id of [...rows.keys()]) if (id.startsWith(`${store}:`)) rows.delete(id);
    },
  };
};

const session = (id: string, project = '') => ({
  id,
  title: id,
  project,
  status: 'idle' as const,
  mode: 'build' as const,
  draft: '',
  queued: [],
  model: '',
  effort: 'high' as const,
  updatedAt: 1,
  messages: [],
});

const legacySnapshot = {
  version: 1,
  savedAt: '',
  activeSessionId: 'old-chat',
  sessions: [session('old-chat', 'legacy app')],
  files: [
    { name: 'index.html', path: 'index.html', type: 'file' as const },
    { name: 'src', path: 'src', type: 'dir' as const, children: [] },
  ],
  fileContents: { 'index.html': '<h1>kept</h1>', 'src/app.ts': 'export {}' },
  checkpoints: [
    { id: 'cp1', sessionId: 'old-chat', label: 'Before', at: 1, seq: 1, files: { 'index.html': 'v0' } },
  ],
  gitRepo: undefined,
};

beforeEach(() => {
  clearCheckpoints();
  vi.mocked(unloadWorkspace).mockClear();
  useStore.setState({
    projects: [],
    projectId: '',
    loadedProjectId: '',
    files: [],
    fileContents: {},
    binaryFiles: {},
    openFilePath: null,
    fsLog: [],
    sessions: [session('fresh')],
    activeSessionId: 'fresh',
  });
});

describe('project isolation', () => {
  it('migrates the old single profile into one project without data loss', async () => {
    const db = fakeDb();
    await db.put('meta', legacySnapshot, 'profile');

    const result = await hydrateProfile(db);

    expect(result.ok).toBe(true);
    expect(result.projects).toHaveLength(1);
    const projectId = result.projectId;
    expect(projectId).toBeTruthy();
    const state = useStore.getState();
    expect(state.projectId).toBe(projectId);
    expect(state.loadedProjectId).toBe(projectId);
    expect(state.projects[0].name).toBe('legacy app');
    expect(state.fileContents).toEqual(legacySnapshot.fileContents);
    expect(state.sessions.map((s) => s.id)).toEqual(['old-chat']);
    // The old bytes stay readable next to the migrated project.
    expect(await db.get('meta', 'profile-v1')).toBeTruthy();
    expect(await db.get('meta', projectKey(projectId))).toBeTruthy();
  });

  it('keeps a new project empty and never touches the old project', async () => {
    const db = fakeDb();
    attachDatabase(db);

    const a = await useStore.getState().newProject('Project A');
    useStore.getState().createFile('index.html');
    useStore.getState().saveFile('index.html', '<h1>project A</h1>');
    useStore.getState().writeProjectFile('src/a.ts', 'export const a = 1;');

    const b = await useStore.getState().newProject('Project B');

    expect(b).not.toBe(a);
    expect(useStore.getState().projectId).toBe(b);
    expect(useStore.getState().fileContents).toEqual({});
    expect(useStore.getState().files).toEqual([]);
    expect(useStore.getState().openFilePath).toBeNull();
    expect(vi.mocked(unloadWorkspace)).toHaveBeenCalled();

    // Project A is still intact in storage.
    const savedA = (await db.get('meta', projectKey(a))) as { fileContents: Record<string, string> };
    expect(savedA.fileContents['index.html']).toBe('<h1>project A</h1>');
    expect(savedA.fileContents['src/a.ts']).toBe('export const a = 1;');

    // Writing in B does not reach A.
    useStore.getState().saveFile('b.txt', 'only in B');
    expect(((await db.get('meta', projectKey(a))) as { fileContents: Record<string, string> }).fileContents).not.toHaveProperty('b.txt');
  });

  it('restores project A exactly when the URL points at it again', async () => {
    const db = fakeDb();
    attachDatabase(db);

    const a = await useStore.getState().newProject('A');
    useStore.getState().saveFile('index.html', 'A content');
    useStore.getState().saveFile('src/app.ts', 'export {}');
    const b = await useStore.getState().newProject('B');
    useStore.getState().saveFile('index.html', 'B content');

    await useStore.getState().openProject(a);

    expect(useStore.getState().projectId).toBe(a);
    expect(useStore.getState().loadedProjectId).toBe(a);
    expect(useStore.getState().fileContents).toEqual({
      'index.html': 'A content',
      'src/app.ts': 'export {}',
    });
    const paths: string[] = [];
    const walk = (nodes: ReturnType<typeof useStore.getState>['files']) => {
      for (const node of nodes) {
        paths.push(node.path);
        if (node.children) walk(node.children);
      }
    };
    walk(useStore.getState().files);
    expect(paths).toContain('src/app.ts');

    // And back to B: no file from A stays behind.
    await useStore.getState().openProject(b);
    expect(useStore.getState().fileContents).toEqual({ 'index.html': 'B content' });
  });

  it('keeps the permission mode across a reload', async () => {
    const db = fakeDb();
    attachDatabase(db);
    await useStore.getState().newProject('A');
    useStore.getState().setSetting('permissionMode', 'allow-all');
    await useStore.getState().saveProjectNow();

    // What a reload looks like: the store resets, the saved record stays.
    useStore.setState({ settings: { ...useStore.getState().settings, permissionMode: 'ask' } });
    const result = await hydrateProfile(db);

    expect(result.ok).toBe(true);
    expect(useStore.getState().settings.permissionMode).toBe('allow-all');
  });

  it('gives each project its own tool tabs and open file', async () => {
    const db = fakeDb();
    attachDatabase(db);
    const a = await useStore.getState().newProject('A');
    useStore.getState().createFile('only-a.ts');
    useStore.getState().openFile('only-a.ts');
    expect(useStore.getState().openFilePath).toBe('only-a.ts');

    await useStore.getState().newProject('B');
    expect(useStore.getState().openFilePath).toBeNull();
    expect(useStore.getState().toolTabs.every((tab) => tab.kind !== 'editor')).toBe(true);

    await useStore.getState().openProject(a);
    // The editor tab and active file belong to A and come back with it.
    expect(useStore.getState().openFilePath).toBe('only-a.ts');
    expect(useStore.getState().toolTabs.some((tab) => tab.kind === 'editor' && tab.path === 'only-a.ts')).toBe(true);
    expect(useStore.getState().fileContents['only-a.ts']).toBe('');
  });
});
