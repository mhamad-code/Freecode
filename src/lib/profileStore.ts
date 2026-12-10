import { openProfileDb, type KeyValueDB } from '../storage/db';
import type { FileNode, Session } from './types';
import { exportCheckpoints, type Checkpoint } from './checkpoints';
import type { GitRepo } from './localGit';
import { newProjectId, newProjectMeta, type ProjectMeta } from './projects';
import { PROFILE_ID } from './profile';

/**
 * On-disk layout (all inside the `meta` store of the `freecode:local` DB):
 *
 *   `profile`          → ProfileRecord (project list, last project, settings)
 *   `project:<id>`     → ProjectSnapshot (one isolated project)
 *
 * Older builds wrote a single `ProfileSnapshot` under `profile`. `migrateLegacy`
 * turns that into one project, so no data is lost.
 */
export const PROFILE_RECORD_VERSION = 2;
export const PROJECT_SNAPSHOT_VERSION = 1;
export const META_STORE = 'meta';
export const PROFILE_KEY = 'profile';
/** The pre-project snapshot, kept read-only so the migration is reversible. */
export const LEGACY_KEY = 'profile-v1';

export interface ProjectSnapshot {
  version: number;
  id: string;
  name: string;
  savedAt: string;
  activeSessionId: string;
  sessions: Session[];
  files: FileNode[];
  fileContents: Record<string, string>;
  binaryFiles?: Record<string, { size: number; type: string; data: string }>;
  checkpoints: Checkpoint[];
  gitRepo?: GitRepo;
  gitIndex?: Record<string, string | null>;
  gitHunkState?: Record<string, Record<string, 'accepted' | 'rejected'>>;
  /** The editor state of this project, restored on a switch. */
  openFilePath?: string | null;
  toolTabs?: { id: string; kind: string; title: string; path?: string }[];
  activeToolId?: string;
}

export interface ProfileRecord {
  version: number;
  projects: ProjectMeta[];
  lastProjectId: string;
  /** Device-wide preferences (theme-independent): permission mode, etc. */
  settings?: Record<string, unknown>;
}

export const projectKey = (id: string): string => `project:${id}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSession = (value: unknown): value is Session =>
  isRecord(value) && typeof value.id === 'string' && Array.isArray(value.messages);

/** A running turn cannot survive a reload: it becomes a resumable turn. */
export function normalizeSessions(sessions: Session[]): Session[] {
  return sessions.filter(isSession).map((session) => {
    const idle = session.status === 'running' || session.status === 'waiting';
    return {
      ...session,
      queued: Array.isArray(session.queued) ? session.queued : [],
      status: idle ? 'idle' : session.status,
      messages: session.messages.map((message) => {
        if (message.kind !== 'assistant' || !message.turn.running) return message;
        return {
          ...message,
          turn: {
            ...message.turn,
            running: false,
            // An interrupted turn stays open: its resume card is inside this
            // section, and a collapsed section cannot be clicked.
            collapsed: !message.turn.agent,
            permission: undefined,
            // The saved agent messages let the user continue instead of
            // starting the turn over; finished tools are never re-run.
            interrupted: Boolean(message.turn.agent),
            durationMs: message.turn.durationMs ?? Date.now() - message.turn.startedAt,
          },
        };
      }),
    };
  });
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

/** Builds the saved body of one project from the live store fields. */
export function buildProjectSnapshot(
  projectId: string,
  name: string,
  source: SnapshotSource,
): ProjectSnapshot {
  return {
    version: PROJECT_SNAPSHOT_VERSION,
    id: projectId,
    name,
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
    openFilePath: source.openFilePath ?? null,
    toolTabs: source.toolTabs,
    activeToolId: source.activeToolId,
  };
}

/** A plain copy of a project snapshot, so callers cannot mutate the cache. */
export function cloneProjectSnapshot(snapshot: ProjectSnapshot): ProjectSnapshot {
  return { ...snapshot, files: [...snapshot.files], checkpoints: [...snapshot.checkpoints] };
}

export interface PersistBackend {
  loadProfile(): Promise<ProfileRecord | undefined>;
  saveProfile(record: ProfileRecord): Promise<void>;
  loadProject(id: string): Promise<ProjectSnapshot | undefined>;
  saveProject(snapshot: ProjectSnapshot): Promise<void>;
}

function idbBackend(db?: KeyValueDB): PersistBackend {
  let handle: Promise<KeyValueDB> | null = db ? Promise.resolve(db) : null;
  const open = () => (handle ??= openProfileDb(PROFILE_ID));
  return {
    loadProfile: async () => readProfileRecord(await open()),
    saveProfile: async (record) => {
      await (await open()).put(META_STORE, record, PROFILE_KEY);
    },
    loadProject: async (id) => readProjectSnapshot(await open(), id),
    saveProject: async (snapshot) => {
      await (await open()).put(META_STORE, snapshot, projectKey(snapshot.id));
    },
  };
}

let backend: PersistBackend | null = null;

/** Swaps the storage backend (tests pass a fake DB; the app uses IndexedDB). */
export function setPersistBackend(next: PersistBackend | null): void {
  backend = next;
}

export function attachDatabase(db: KeyValueDB): void {
  backend = idbBackend(db);
}

export function persistBackend(): PersistBackend {
  backend ??= idbBackend();
  return backend;
}

const isProjectMeta = (value: unknown): value is ProjectMeta =>
  isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string';

export function isProfileRecord(value: unknown): value is ProfileRecord {
  if (!isRecord(value)) return false;
  if (value.version !== PROFILE_RECORD_VERSION) return false;
  if (!Array.isArray(value.projects) || !value.projects.every(isProjectMeta)) return false;
  if (typeof value.lastProjectId !== 'string') return false;
  return true;
}

export function isProjectSnapshot(value: unknown): value is ProjectSnapshot {
  if (!isRecord(value)) return false;
  if (value.version !== PROJECT_SNAPSHOT_VERSION) return false;
  if (typeof value.id !== 'string') return false;
  if (!Array.isArray(value.sessions)) return false;
  if (value.fileContents !== undefined && !isRecord(value.fileContents)) return false;
  return true;
}

/** The old single-profile snapshot, as written by builds before projects. */
export interface LegacySnapshot {
  version: number;
  activeSessionId?: string;
  sessions: Session[];
  files?: FileNode[];
  fileContents?: Record<string, string>;
  binaryFiles?: Record<string, { size: number; type: string; data: string }>;
  checkpoints?: Checkpoint[];
  gitRepo?: GitRepo;
  gitIndex?: Record<string, string | null>;
  gitHunkState?: Record<string, Record<string, 'accepted' | 'rejected'>>;
}

export interface MigrationResult {
  record: ProfileRecord;
  project: ProjectSnapshot;
}

/**
 * Turns the old single-profile snapshot into one project. The id is generated
 * once; every file, chat, checkpoint and commit moves into that project.
 */
export function migrateLegacy(legacy: LegacySnapshot, id = newProjectId()): MigrationResult {
  const meta = newProjectMeta(id, legacy.sessions.find((s) => s.project)?.project ?? undefined);
  const project: ProjectSnapshot = {
    version: PROJECT_SNAPSHOT_VERSION,
    id,
    name: meta.name,
    savedAt: new Date().toISOString(),
    activeSessionId: legacy.activeSessionId ?? legacy.sessions[0]?.id ?? '',
    sessions: legacy.sessions,
    files: legacy.files ?? [],
    fileContents: legacy.fileContents ?? {},
    binaryFiles: legacy.binaryFiles,
    checkpoints: legacy.checkpoints ?? [],
    gitRepo: legacy.gitRepo,
    gitIndex: legacy.gitIndex,
    gitHunkState: legacy.gitHunkState,
  };
  return {
    record: { version: PROFILE_RECORD_VERSION, projects: [meta], lastProjectId: id },
    project,
  };
}

/** Only records this build understands are migrated (never a newer schema). */
const looksLegacy = (value: unknown): value is LegacySnapshot =>
  isRecord(value) &&
  typeof value.version === 'number' &&
  value.version <= 1 &&
  Array.isArray(value.sessions) &&
  !Array.isArray(value.projects);

/**
 * Reads the profile record, migrating the old snapshot on the way. Returns
 * undefined when this browser has no saved data at all.
 */
export async function readProfileRecord(db: KeyValueDB): Promise<ProfileRecord | undefined> {
  const stored = await db.get(META_STORE, PROFILE_KEY);
  if (isProfileRecord(stored)) return stored;
  if (!looksLegacy(stored)) return undefined;

  const { record, project } = migrateLegacy(stored);
  // Keep the original bytes for rollback, then move the data into the project.
  await db.put(META_STORE, stored, LEGACY_KEY);
  await db.put(META_STORE, project, projectKey(project.id));
  await db.put(META_STORE, record, PROFILE_KEY);
  return record;
}

export async function readProjectSnapshot(
  db: KeyValueDB,
  id: string,
): Promise<ProjectSnapshot | undefined> {
  const stored = await db.get(META_STORE, projectKey(id));
  return isProjectSnapshot(stored) ? stored : undefined;
}
