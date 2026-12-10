import { openProfileDb, type KeyValueDB } from '../storage/db';
import type { FileNode, Session } from './types';
import type { GitRepo } from './localGit';
import {
  exportCheckpoints,
  restoreCheckpoints,
  type Checkpoint,
} from './checkpoints';
import { useStore, type Settings } from '../store';
import { PROFILE_ID } from './profile';
import {
  META_STORE,
  PROFILE_KEY,
  PROFILE_RECORD_VERSION,
  attachDatabase,
  buildProjectSnapshot,
  isProfileRecord,
  isProjectSnapshot,
  normalizeSessions,
  persistBackend,
  readProfileRecord,
  readProjectSnapshot,
  type ProjectSnapshot,
} from './profileStore';
import { newProjectMeta, type ProjectMeta } from './projects';

export { PROFILE_ID };
export { attachDatabase, setPersistBackend, persistBackend, migrateLegacy, projectKey, LEGACY_KEY, META_STORE, PROFILE_KEY, PROFILE_RECORD_VERSION, PROJECT_SNAPSHOT_VERSION } from './profileStore';
export type { PersistBackend, ProfileRecord, ProjectSnapshot } from './profileStore';
/** The single-profile snapshot format used before projects existed. */
export const SNAPSHOT_VERSION = 1;
const SAVE_DELAY_MS = 800;

export interface ProfileSnapshot {
  version: number;
  savedAt: string;
  activeSessionId: string;
  sessions: Session[];
  files: FileNode[];
  fileContents: Record<string, string>;
  binaryFiles?: Record<string, { size: number; type: string; data: string }>;
  checkpoints: Checkpoint[];
  /** The local git object store, so commits and branches survive a reload. */
  gitRepo?: GitRepo;
  gitIndex?: Record<string, string | null>;
  gitHunkState?: Record<string, Record<string, 'accepted' | 'rejected'>>;
}

export interface SnapshotSource {
  activeSessionId: string;
  sessions: Session[];
  files: FileNode[];
  fileContents: Record<string, string>;
  binaryFiles?: Record<string, { size: number; type: string; data: string }>;
  gitRepo?: GitRepo;
  gitIndex?: Record<string, string | null>;
  gitHunkState?: Record<string, Record<string, 'accepted' | 'rejected'>>;
  openFilePath?: string | null;
  toolTabs?: { id: string; kind: string; title: string; path?: string }[];
  activeToolId?: string;
}

export function buildSnapshot(source: SnapshotSource): ProfileSnapshot {
  return {
    version: SNAPSHOT_VERSION,
    savedAt: new Date().toISOString(),
    activeSessionId: source.activeSessionId,
    sessions: source.sessions,
    files: source.files,
    fileContents: source.fileContents,
    binaryFiles: source.binaryFiles,
    checkpoints: exportCheckpoints(),
    gitRepo: source.gitRepo,
    gitIndex: source.gitIndex,
    gitHunkState: source.gitHunkState,
  };
}

export { buildProjectSnapshot };
export type { SnapshotSource as ProjectSnapshotSource };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSession = (value: unknown): value is Session =>
  isRecord(value) && typeof value.id === 'string' && Array.isArray(value.messages);

function isCheckpoint(value: unknown): value is Checkpoint {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.sessionId === 'string' &&
    isRecord(value.files) &&
    Object.values(value.files).every((text) => typeof text === 'string')
  );
}

export function isProfileSnapshot(value: unknown): value is ProfileSnapshot {
  if (!isRecord(value)) return false;
  if (typeof value.version !== 'number' || value.version > SNAPSHOT_VERSION) return false;
  if (!Array.isArray(value.sessions) || !value.sessions.every(isSession)) return false;
  if (value.fileContents !== undefined && !isRecord(value.fileContents)) return false;
  if (value.files !== undefined && !Array.isArray(value.files)) return false;
  if (value.gitRepo !== undefined && !isRecord(value.gitRepo)) return false;
  if (value.gitIndex !== undefined && !isRecord(value.gitIndex)) return false;
  return true;
}

/**
 * The old single-profile read/write pair. Only the migration and its test use
 * them now; the app saves per project.
 */
export async function saveProfile(db: KeyValueDB, snapshot: ProfileSnapshot): Promise<void> {
  await db.put(META_STORE, snapshot, PROFILE_KEY);
}

export async function loadProfile(db: KeyValueDB): Promise<ProfileSnapshot | undefined> {
  const stored = await db.get(META_STORE, PROFILE_KEY);
  if (!isProfileSnapshot(stored)) return undefined;
  return {
    version: stored.version,
    savedAt: typeof stored.savedAt === 'string' ? stored.savedAt : '',
    activeSessionId: typeof stored.activeSessionId === 'string' ? stored.activeSessionId : '',
    sessions: normalizeSessions(stored.sessions),
    files: Array.isArray(stored.files) ? stored.files : [],
    fileContents: isRecord(stored.fileContents) ? (stored.fileContents as Record<string, string>) : {},
    binaryFiles: isRecord(stored.binaryFiles)
      ? (stored.binaryFiles as Record<string, { size: number; type: string; data: string }>)
      : undefined,
    checkpoints: Array.isArray(stored.checkpoints)
      ? stored.checkpoints.filter(isCheckpoint)
      : [],
    gitRepo: isRecord(stored.gitRepo) ? (stored.gitRepo as unknown as GitRepo) : undefined,
    gitIndex: isRecord(stored.gitIndex) ? (stored.gitIndex as Record<string, string | null>) : undefined,
    gitHunkState: isRecord(stored.gitHunkState)
      ? (stored.gitHunkState as Record<string, Record<string, 'accepted' | 'rejected'>>)
      : undefined,
  };
}

export interface SnapshotPayload {
  sessions: Session[];
  activeSessionId?: string;
  files?: FileNode[];
  fileContents?: Record<string, string>;
  binaryFiles?: Record<string, { size: number; type: string; data: string }>;
  checkpoints?: Checkpoint[];
  settings?: Partial<Settings>;
  skills?: import('./types').Skill[];
  gitRepo?: GitRepo;
  gitIndex?: Record<string, string | null>;
  gitHunkState?: Record<string, Record<string, 'accepted' | 'rejected'>>;
  /** Replaces the open project instead of merging into it. */
  replace?: boolean;
}

/** Applies a snapshot (from this device or an imported archive) to the store. */
export function applySnapshot(payload: SnapshotPayload): void {
  const sessions = normalizeSessions(payload.sessions);
  if (!sessions.length) return;
  if (payload.replace) restoreCheckpoints(payload.checkpoints ?? []);
  else if (payload.checkpoints?.length) restoreCheckpoints(payload.checkpoints);
  useStore.getState().hydrate({
    sessions,
    activeSessionId: payload.activeSessionId,
    files: payload.files,
    fileContents: payload.fileContents,
    binaryFiles: payload.binaryFiles,
    settings: payload.settings,
    skills: payload.skills,
    gitRepo: payload.gitRepo,
    gitIndex: payload.gitIndex,
    gitHunkState: payload.gitHunkState,
    replace: payload.replace,
  });
}

/** Loads one project snapshot into the store (used when the URL changes). */
export function applyProject(
  snapshot: ProjectSnapshot,
  projects: ProjectMeta[],
  settings?: Record<string, unknown>,
): void {
  const sessions = normalizeSessions(snapshot.sessions);
  const fresh = sessions.length ? sessions : undefined;
  restoreCheckpoints(Array.isArray(snapshot.checkpoints) ? snapshot.checkpoints.filter(isCheckpoint) : []);
  useStore.getState().hydrate({
    sessions: fresh ?? useStore.getState().sessions,
    activeSessionId: snapshot.activeSessionId,
    files: Array.isArray(snapshot.files) ? snapshot.files : [],
    fileContents: isRecord(snapshot.fileContents)
      ? (snapshot.fileContents as Record<string, string>)
      : {},
    binaryFiles: isRecord(snapshot.binaryFiles)
      ? (snapshot.binaryFiles as Record<string, { size: number; type: string; data: string }>)
      : {},
    settings: settings as Partial<Settings> | undefined,
    gitRepo: isRecord(snapshot.gitRepo) ? (snapshot.gitRepo as unknown as GitRepo) : undefined,
    gitIndex: isRecord(snapshot.gitIndex)
      ? (snapshot.gitIndex as Record<string, string | null>)
      : {},
    gitHunkState: isRecord(snapshot.gitHunkState)
      ? (snapshot.gitHunkState as Record<string, Record<string, 'accepted' | 'rejected'>>)
      : {},
    replace: true,
  });
  useStore.setState({
    projectId: snapshot.id,
    loadedProjectId: snapshot.id,
    projects,
    openFilePath: snapshot.openFilePath ?? null,
    ...(snapshot.toolTabs?.length
      ? {
          toolTabs: snapshot.toolTabs as import('./types').ToolTab[],
          activeToolId: snapshot.activeToolId ?? snapshot.toolTabs[0].id,
        }
      : {}),
  });
}

export interface HydrateResult {
  ok: boolean;
  projectId: string;
  projects: ProjectMeta[];
}

/**
 * Restores the profile record and the last project. Migrates the old
 * single-profile snapshot into the first project when it is still there.
 */
export async function hydrateStore(db?: KeyValueDB): Promise<boolean> {
  const result = await hydrateProfile(db);
  return result.ok;
}

export async function hydrateProfile(db?: KeyValueDB): Promise<HydrateResult> {
  const empty: HydrateResult = { ok: false, projectId: '', projects: [] };
  try {
    if (db) attachDatabase(db);
    const handle = db ?? (await openProfileDb(PROFILE_ID));
    if (!db) attachDatabase(handle);
    const record = await readProfileRecord(handle);
    if (!record) return empty;
    const projectId =
      record.projects.find((p) => p.id === record.lastProjectId)?.id ??
      record.projects[0]?.id ??
      '';
    if (!projectId) return empty;
    const snapshot = await readProjectSnapshot(handle, projectId);
    if (snapshot) applyProject(snapshot, record.projects, record.settings);
    else {
      // The list survived but the project body did not: start it empty.
      useStore.setState({
        projectId,
        loadedProjectId: projectId,
        projects: record.projects,
        ...(record.settings ? { settings: { ...useStore.getState().settings, ...(record.settings as Partial<Settings>) } } : {}),
      });
    }
    return { ok: true, projectId, projects: record.projects };
  } catch {
    // No IndexedDB (private mode, blocked storage): the app still runs, it just
    // does not survive a reload.
    return empty;
  }
}

/** Saves the open project and the project list right now. */
export async function saveOpenProject(): Promise<void> {
  const state = useStore.getState();
  if (!state.projectId) return;
  const name = state.projects.find((p) => p.id === state.projectId)?.name ?? state.projectId;
  const backend = persistBackend();
  const snapshot = buildProjectSnapshot(state.projectId, name, state);
  await backend.saveProject(snapshot);
  await backend.saveProfile({
    version: PROFILE_RECORD_VERSION,
    projects: state.projects.map((p) =>
      p.id === state.projectId ? { ...p, updatedAt: Date.now() } : p,
    ),
    lastProjectId: state.projectId,
    settings: state.settings as unknown as Record<string, unknown>,
  });
}

/**
 * Writes the profile after store changes, debounced, and once more when the tab
 * is hidden. Nothing here touches the provider keys: those stay in the vault.
 */
export function startPersistence(): () => void {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return () => undefined;
  let timer: number | undefined;
  let saving = false;
  let again = false;

  const save = async () => {
    if (saving) {
      again = true;
      return;
    }
    saving = true;
    try {
      await saveOpenProject();
    } catch {
      // Quota or a closed database: keep the app usable, try again next change.
    } finally {
      saving = false;
      if (again) {
        again = false;
        schedule();
      }
    }
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = undefined;
      void save();
    }, SAVE_DELAY_MS);
  };

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    void save();
  };

  const unsubscribe = useStore.subscribe(schedule);
  window.addEventListener('pagehide', flush);
  return () => {
    unsubscribe();
    window.removeEventListener('pagehide', flush);
    if (timer) clearTimeout(timer);
  };
}

export { isProfileRecord, isProjectSnapshot, newProjectMeta };
export type { ProjectMeta };
