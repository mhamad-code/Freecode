import { create } from 'zustand';
import type {
  AgentSnapshot,
  AssistantMessage,
  AssistantTurn,
  ChangedFile,
  DiffLine,
  Effort,
  FileNode,
  GitState,
  Integration,
  McpServer,
  Message,
  Mode,
  Permission,
  Session,
  Skill,
  ToastItem,
  ToolKind,
  ToolTab,
  ToolTabKind,
  UsageReport,
} from './lib/types';
import type { ScenarioStep } from './lib/mock/scenario';
import { uid } from './lib/ids';
import {
  NOTIFICATION_CAP,
  clearStoredNotifications,
  deleteStoredNotification,
  persistNotification,
  syncNotificationChrome,
  unreadCount,
  type AppNotification,
} from './lib/notifications';
import { builtinSkills } from './lib/builtinSkills';
import { saveSkills, skillPromptList } from './lib/skills';
import { parseMcpServersJson, readMcpHeader, saveMcpHeader, testMcpServer } from './lib/mcp';
import type { SiteTemplateDef } from './lib/templates';
import { collectInstructions } from './lib/instructions';
import { buildSummary, contextBreakdown, historyForModel, SUMMARY_THRESHOLD } from './lib/contextWindow';
import { allowRule, canRemember, ruleFromPermission, ruleKey, rulesFor } from './lib/agentRules';
import { recordWrite } from './lib/projectIndex';
import { toolDetail } from './lib/toolDetail';
import { parseCommand } from './lib/commands';
import { EMPTY_GIT, EMPTY_USAGE } from './lib/empty';
import { INTEGRATION_CATALOG } from './lib/integrations';
import type { Lang } from './lib/i18n';
import { runLiveTurn, type AskRequest } from './lib/agentClient.local';
import { NoWorkingModelError } from './lib/modelProbe';
import { translate } from './lib/i18n';
import { isMockMode } from './lib/modelCatalog';
import type { PermissionMode } from './engine/agent/permissions';
import type { ChatMessage } from './engine/providers/types';
import { ERROR_HINT, ProviderError } from './engine/providers/errors';
import { mountWorkspace, removeFile, syncFile, unloadWorkspace } from './runtime/workspace';
import { runtimeSnapshot } from './runtime/state';
import { removeProjectFiles } from './lib/projectBridge';
import {
  PROFILE_RECORD_VERSION,
  buildProjectSnapshot,
  normalizeSessions,
  persistBackend,
  type ProjectSnapshot,
} from './lib/profileStore';
import { newProjectId, newProjectMeta, type ProjectMeta } from './lib/projects';
import {
  captureCheckpoint,
  diffContents,
  getCheckpoint,
  restoreCheckpoints,
  treeFromContents,
} from './lib/checkpoints';
import { findNode, insertDir, insertFile, removeAt, renameAt, subtreePaths } from './lib/fileTree';
import { uniquePath } from './lib/pathValidation';
import { applyHunks, diffHunks, diffStats } from './lib/diff';
import {
  aheadCount,
  branchContents,
  branchLog,
  commitFiles,
  emptyRepo,
  headContents,
  isDirty,
  type GitRepo,
} from './lib/localGit';

export type UploadEntry =
  | { path: string; text: string; size: number }
  | { path: string; binary: { size: number; type: string; data: string } };

export interface FsLogEntry {
  id: string;
  op: string;
  path: string;
  at: number;
}

export interface Settings {
  advancedMode: boolean;
  sendEnter: boolean;
  suggestions: boolean;
  sounds: boolean;
  desktopNotifications: boolean;
  autoRenew: boolean;
  keepAlive: boolean;
  autoArchive: string;
  permissionMode: string;
  includeAgents: boolean;
  transparency: number;
  reduceMotion: boolean;
  accent: string;
  /** Compact (default) or Comfortable (×1.1) interface scale. */
  interfaceSize: 'compact' | 'comfortable';
  /**
   * Optional model per sub-agent role. Missing means "use the composer model",
   * which is the default for every role.
   */
  roleModels: Partial<Record<'finder' | 'planner' | 'reviewer', string>>;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

let runToken = 0;
const liveControllers = new Map<string, AbortController>();
const permissionWaiters = new Map<string, (d: 'allow-once' | 'allow-always' | 'deny') => void>();

const touch = (s: Session): Session => ({ ...s, updatedAt: Date.now() });

const pushLog = (list: FsLogEntry[], op: string, path: string): FsLogEntry[] =>
  [{ id: uid(), op, path, at: Date.now() }, ...list].slice(0, 100);

/** Adds a file (and its folders) to the tree without opening it. */
const insertPath = (nodes: FileNode[], path: string, status: 'A' | 'M'): FileNode[] => {
  const parts = path.split('/').filter(Boolean);
  const visit = (level: FileNode[], depth: number): FileNode[] => {
    const name = parts[depth];
    const full = parts.slice(0, depth + 1).join('/');
    if (depth === parts.length - 1) {
      const existing = level.find((n) => n.type === 'file' && n.path === full);
      if (existing) return level.map((n) => (n === existing ? { ...n, status } : n));
      return [...level, { name, path: full, type: 'file', status }];
    }
    const dir = level.find((n) => n.type === 'dir' && n.path === full);
    if (dir) {
      return level.map((n) =>
        n === dir ? { ...n, children: visit(n.children ?? [], depth + 1) } : n,
      );
    }
    return [...level, { name, path: full, type: 'dir', children: visit([], depth + 1) }];
  };
  return visit(nodes, 0);
};

/** Sends the next queued message once the current turn has finished. */
function drainQueue(get: () => AppStore) {
  const state = get();
  const session = state.sessions.find((s) => s.id === state.activeSessionId);
  if (!session || session.status === 'running' || !session.queued.length) return;
  const next = session.queued[0];
  state.removeQueued(0);
  state.send(next);
}

const patchTurn = (
  sessions: Session[],
  sid: string,
  turnId: string,
  fn: (t: AssistantTurn) => void,
): Session[] =>
  sessions.map((s) => {
    if (s.id !== sid) return s;
    return touch({
      ...s,
      messages: s.messages.map((m) => {
        if (m.kind !== 'assistant' || m.turn.id !== turnId) return m;
        const turn = structuredClone(m.turn);
        fn(turn);
        return { ...m, turn } as AssistantMessage;
      }),
    });
  });

const lastAssistant = (s: Session) => {
  for (let i = s.messages.length - 1; i >= 0; i--) {
    const m = s.messages[i];
    if (m.kind === 'assistant') return m.turn;
  }
  return undefined;
};

/**
 * The Changes panel is a view of three real things: the HEAD tree, the staged
 * index and the working files. Every mutation recomputes it from those, so the
 * panel can never drift from what a commit would write.
 */
function computeGit(
  repo: GitRepo,
  index: Record<string, string | null>,
  contents: Record<string, string>,
  hunkState: Record<string, Record<string, 'accepted' | 'rejected'>>,
): GitState {
  const head = headContents(repo);
  const paths = new Set([...Object.keys(head), ...Object.keys(contents), ...Object.keys(index)]);
  const files: ChangedFile[] = [];
  for (const path of [...paths].sort()) {
    if (path.startsWith('.freecode/')) continue;
    const before = head[path];
    const after = contents[path];
    const stagedEntry = index[path];
    const staged = stagedEntry !== undefined && (stagedEntry ?? undefined) !== before;
    if (before === after && !staged) continue;
    const status: ChangedFile['status'] =
      before === undefined ? 'A' : after === undefined ? 'D' : 'M';
    const working = after ?? (typeof stagedEntry === 'string' ? stagedEntry : '');
    const hunks = diffHunks(before ?? '', working).map((hunk) => ({
      ...hunk,
      state:
        after !== undefined && stagedEntry === after
          ? ('accepted' as const)
          : hunkState[path]?.[hunk.id] ?? ('pending' as const),
    }));
    const stats = diffStats(hunks);
    files.push({ path, status, additions: stats.additions, deletions: stats.deletions, staged, hunks });
  }
  return {
    branch: repo.branch,
    ahead: aheadCount(repo),
    behind: 0,
    files,
    commits: branchLog(repo).map((commit) => ({
      hash: commit.sha.slice(0, 7),
      message: commit.message,
      author: commit.author,
      at: commit.at,
    })),
    branches: Object.keys(repo.branches)
      .sort()
      .map((name) => ({
        name,
        current: name === repo.branch,
        ahead: name === repo.branch ? aheadCount(repo) : 0,
        behind: 0,
      })),
  };
}

/** Recomputes the Changes view after the working files move. */
const gitFor = (s: AppStore, contents: Record<string, string>) =>
  computeGit(s.gitRepo, s.gitIndex, contents, s.gitHunkState);

/** Writes a checkout's tree into the runtime and the agent's project FS. */
function applyWorkingTree(
  state: { fileContents: Record<string, string>; projectId: string },
  contents: Record<string, string>,
): void {
  const removed = Object.keys(state.fileContents).filter((path) => contents[path] === undefined);
  for (const path of removed) void removeFile(path);
  if (removed.length) void removeProjectFiles(state.projectId, removed);
  for (const [path, text] of Object.entries(contents)) {
    if (state.fileContents[path] !== text) void syncFile(path, text);
  }
}

interface AppStore {
  themeId: string;
  lang: Lang;
  setTheme: (id: string) => void;
  setLang: (l: Lang) => void;
  /** The open project. Its id is in the URL (`/p/:projectId`). */
  projectId: string;
  /** Id whose project state is currently loaded, so a switch happens once. */
  loadedProjectId: string;
  projects: ProjectMeta[];
  /** Persists the open project and the project list right now. */
  saveProjectNow: () => Promise<void>;
  /**
   * Unloads the open project, stops its runtime and loads `id` from storage.
   * Every project-scoped field is replaced, so nothing old stays visible.
   */
  openProject: (id: string) => Promise<boolean>;
  /** Creates an empty project (or one from a template) and opens it. */
  newProject: (name?: string) => Promise<string>;
  /** Renames a project in the list; the files are untouched. */
  renameProject: (id: string, name: string) => void;
  /** The plan recorded by plan_propose; shown in the Plan panel. */
  agentPlan: { text: string; at: number } | null;
  setAgentPlan: (text: string) => void;
  /** The status recorded by mission_update. */
  missionState: { status: string; progress?: string; at: number } | null;
  setMissionState: (state: { status: string; progress?: string }) => void;
  settings: Settings;
  setSetting: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  resetSettings: () => void;
  restoreBackup: (payload: { settings?: Partial<Settings>; sessions?: Session[] }) => void;
  /** Loads a saved profile: chats, active chat, project files and settings. */
  hydrate: (payload: {
    sessions: Session[];
    activeSessionId?: string;
    files?: FileNode[];
    fileContents?: Record<string, string>;
    binaryFiles?: Record<string, { size: number; type: string; data: string }>;
    settings?: Partial<Settings>;
    skills?: Skill[];
    gitRepo?: GitRepo;
    gitIndex?: Record<string, string | null>;
    gitHunkState?: Record<string, Record<string, 'accepted' | 'rejected'>>;
    /** Replaces the project state instead of merging into it. */
    replace?: boolean;
  }) => void;
  /** Skills hydrated from IndexedDB after the profile loads. */
  setSkills: (skills: Skill[]) => void;

  mode: 'code' | 'chat';
  setMode: (m: 'code' | 'chat') => void;
  drawerOpen: boolean;
  setDrawer: (v: boolean) => void;
  drawerPinned: boolean;
  setDrawerPinned: (v: boolean) => void;
  paletteOpen: boolean;
  setPalette: (v: boolean) => void;

  sessions: Session[];
  activeSessionId: string;
  setActiveSession: (id: string) => void;
  newSession: () => string;
  closeSession: (id: string) => void;
  deleteAllChats: () => void;
  renameSession: (id: string, title: string) => void;
  duplicateSession: (id: string) => string | null;
  togglePinSession: (id: string) => void;
  toggleArchiveSession: (id: string) => void;
  setSessionProject: (id: string, project: string) => void;
  moveSession: (id: string, delta: number) => void;
  /** Drops every message after this one, keeping the conversation readable. */
  truncateFromMessage: (id: string) => void;
  /** Replaces this message and sends the new text, dropping what followed. */
  resendFromMessage: (id: string, text: string) => void;
  setDraft: (text: string) => void;
  setSessionMode: (m: Mode) => void;
  setModel: (m: string) => void;
  setEffort: (e: Effort) => void;
  send: (text: string) => void;
  stop: () => void;
  /** Continues a turn that a reload interrupted, from its saved state. */
  resumeTurn: (turnId: string) => void;
  respondPermission: (decision: 'allow-once' | 'allow-always' | 'deny') => void;
  toggleTurn: (turnId: string, collapsed: boolean) => void;

  toolTabs: ToolTab[];
  activeToolId: string;
  toolOpen: boolean;
  openTool: (kind: ToolTabKind, path?: string) => void;
  closeTool: (id: string) => void;
  setActiveTool: (id: string) => void;
  setToolOpen: (v: boolean) => void;
  dockOpen: boolean;
  setDockOpen: (v: boolean) => void;
  dockHeight: number;
  setDockHeight: (h: number) => void;

  enqueue: (text: string) => void;
  removeQueued: (index: number) => void;
  restoreCheckpoint: (turnId: string, scope: 'both' | 'code' | 'chat') => void;
  dismissRecovery: (turnId: string) => void;
  /** A file written by the agent, mirrored into the editor. */
  writeProjectFile: (path: string, contents: string) => void;

  files: FileNode[];
  openFilePath: string | null;
  openFile: (path: string) => void;
  /** Creates an empty file (and its folders) in the in-memory project. */
  createFile: (path: string) => void;
  /** Creates an empty folder, which is kept even without files. */
  createFolder: (path: string) => void;
  /** Adds uploaded files (text or binary) in one commit. */
  addFiles: (entries: UploadEntry[]) => void;
  renamePath: (from: string, to: string) => void;
  duplicatePath: (path: string) => string | undefined;
  deletePath: (path: string, opts?: { confirm?: boolean }) => void;
  saveFile: (path: string, content: string) => void;
  fileContents: Record<string, string>;
  /** Files that are not UTF-8 text; stored as base64 for download. */
  binaryFiles: Record<string, { size: number; type: string; data: string }>;
  /** Mutations made from the workspace panels, newest first. */
  fsLog: FsLogEntry[];
  logFs: (op: string, path: string) => void;

  git: GitState;
  /** Object store of the local repository (blobs, trees, commits). */
  gitRepo: GitRepo;
  /** Staged content per path; `null` means a staged deletion. */
  gitIndex: Record<string, string | null>;
  /** Per-file hunk decisions, keyed by the diff hunk id. */
  gitHunkState: Record<string, Record<string, 'accepted' | 'rejected'>>;
  stageFile: (path: string) => void;
  unstageFile: (path: string) => void;
  stageAll: (v: boolean) => void;
  acceptHunk: (path: string, hunkId: string) => void;
  rejectHunk: (path: string, hunkId: string) => void;
  acceptAll: () => void;
  discardPath: (path: string) => void;
  /** Commits the staged changes and returns the real commit sha. */
  commitLocal: (msg: string) => Promise<string | null>;
  createBranch: (name: string) => void;
  checkout: (branch: string) => void;
  deleteBranch: (name: string) => void;
  /** Replaces the working tree with a remote branch (import or pull). */
  applyRemote: (
    files: Record<string, string>,
    meta: { owner: string; repo: string; branch: string; sha: string; mode: 'import' | 'pull' },
  ) => Promise<void>;

  integrations: Integration[];
  connectIntegration: (id: string, account: string) => void;
  disconnectAccount: (id: string, accountId: string) => void;
  skills: Skill[];
  /** The skill picked in Skills mode; its body is mandatory for the turn. */
  activeSkill: string | null;
  toggleSkill: (id: string) => void;
  addSkill: (name: string, description: string, body?: string) => void;
  installSkill: (skill: Skill) => void;
  updateSkill: (id: string, patch: Partial<Skill>) => void;
  removeSkill: (id: string) => void;
  markSkillUsed: (id: string) => void;
  setActiveSkill: (id: string | null) => void;
  /** Global instructions appended after AGENTS.md and .freecode/rules.md. */
  globalInstructions: string;
  setGlobalInstructions: (text: string) => void;
  /** Context-window breakdown popover (composer and /context). */
  contextOpen: boolean;
  setContextOpen: (open: boolean) => void;
  /** Locally summarizes earlier messages for the model (never deletes them). */
  compactSession: () => Promise<void>;
  clearCompaction: () => void;
  mcp: McpServer[];
  toggleMcp: (id: string) => void;
  toggleMcpTool: (serverId: string, tool: string) => void;
  addMcpServer: (input: {
    name: string;
    url: string;
    transport: 'http' | 'sse';
    headerName?: string;
    /** Session-only; never persisted in the profile. */
    headerValue?: string;
    policy?: 'ask' | 'auto' | 'block';
  }) => string;
  updateMcpServer: (
    id: string,
    patch: Partial<Pick<McpServer, 'name' | 'url' | 'transport' | 'policy' | 'headerName' | 'status'>>,
  ) => void;
  removeMcpServer: (id: string) => void;
  /** Real initialize + tools/list with a measured latency. */
  testMcp: (id: string) => Promise<{ ok: boolean; latencyMs: number; tools?: number; error?: string }>;
  setMcpPolicy: (id: string, policy: 'ask' | 'auto' | 'block') => void;
  setMcpToolPolicy: (serverId: string, tool: string, policy: 'ask' | 'allow' | 'block') => void;
  importMcp: (json: string) => { added: number; skipped: { name: string; reason: string }[] };

  /** Writes a bundled static template into the project and starts a chat. */
  applyTemplate: (template: SiteTemplateDef) => string | null;

  usage: UsageReport;
  sessionUsage: { context: number; cost: number; tokens: number };
  toasts: ToastItem[];
  toast: (text: string, action?: string, onAction?: () => void) => void;
  dismissToast: (id: string) => void;
  notifications: AppNotification[];
  hydrateNotifications: (list: AppNotification[]) => void;
  pushNotification: (n: AppNotification) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  dismissNotification: (id: string) => void;
  clearNotifications: () => void;
  resolveSessionNotifications: (sessionId: string) => void;
  seek: string | null;
  setSeek: (v: string | null) => void;
  activityFilter: string;
  setActivityFilter: (v: string) => void;
}

const newChatSession = (projectName?: string): Session => ({
  id: uid(),
  title: 'New chat',
  project: projectName ?? '',
  status: 'idle',
  mode: 'build',
  draft: '',
  queued: [],
  model: '',
  effort: 'high',
  updatedAt: Date.now(),
  messages: [],
});

const initialSession = newChatSession();

/** Tool tabs belong to one project: a switch must not carry them over. */
const defaultToolTabs = (): ToolTab[] => [
  { id: 'tab-launcher', kind: 'launcher', title: 'New tab' },
  { id: 'tab-files', kind: 'files', title: 'Files' },
];

const emptyGitState = () => computeGit(emptyRepo(), {}, {}, {});

export const useStore = create<AppStore>((set, get) => ({
  themeId: localStorage.getItem('fc.theme') || 'dark',
  lang: (localStorage.getItem('fc.lang') as Lang) || 'en',
  setTheme: (id) => {
    localStorage.setItem('fc.theme', id);
    set({ themeId: id });
  },
  setLang: (l) => {
    localStorage.setItem('fc.lang', l);
    set({ lang: l });
  },
  projectId: '',
  loadedProjectId: '',
  projects: [],
  saveProjectNow: async () => {
    const state = get();
    if (!state.projectId) return;
    const name = state.projects.find((p) => p.id === state.projectId)?.name ?? state.projectId;
    const backend = persistBackend();
    await backend.saveProject(
      buildProjectSnapshot(state.projectId, name, {
        ...state,
        files: state.files.length ? state.files : treeFromContents(state.fileContents),
      }),
    );
    await backend.saveProfile({
      version: PROFILE_RECORD_VERSION,
      projects: state.projects.map((p) =>
        p.id === state.projectId ? { ...p, updatedAt: Date.now() } : p,
      ),
      lastProjectId: state.projectId,
      settings: state.settings as unknown as Record<string, unknown>,
    });
  },
  openProject: async (id) => {
    if (!id) return false;
    const state = get();
    if (state.loadedProjectId === id) return true;
    if (state.loadedProjectId) {
      // Never lose the open project's latest edits on a switch.
      try {
        await get().saveProjectNow();
      } catch {
        // Storage blocked: the switch still happens.
      }
    }
    await unloadWorkspace(Object.keys(state.fileContents));
    let list = state.projects;
    if (!list.some((p) => p.id === id)) list = [...list, newProjectMeta(id)];
    let snapshot: ProjectSnapshot | undefined;
    try {
      snapshot = await persistBackend().loadProject(id);
    } catch {
      snapshot = undefined;
    }
    const name = list.find((p) => p.id === id)?.name;
    const fresh = newChatSession(name);
    const sessions = snapshot ? normalizeSessions(snapshot.sessions) : [];
    const activeSessionId =
      (snapshot?.activeSessionId && sessions.some((s) => s.id === snapshot!.activeSessionId)
        ? snapshot.activeSessionId
        : sessions[0]?.id) ?? fresh.id;
    const fileContents = snapshot?.fileContents ?? {};
    // An older snapshot can hold contents without a tree: rebuild it.
    const files = snapshot?.files?.length ? snapshot.files : treeFromContents(fileContents);
    const binaryFiles = snapshot?.binaryFiles ?? {};
    const gitRepo = snapshot?.gitRepo ?? emptyRepo();
    const gitIndex = snapshot?.gitIndex ?? {};
    const gitHunkState = snapshot?.gitHunkState ?? {};
    restoreCheckpoints(snapshot?.checkpoints ?? []);
    set({
      projectId: id,
      loadedProjectId: id,
      projects: list,
      files,
      fileContents,
      binaryFiles,
      fsLog: [],
      openFilePath: snapshot?.openFilePath ?? null,
      agentPlan: null,
      missionState: null,
      toolTabs: snapshot?.toolTabs?.length ? (snapshot.toolTabs as ToolTab[]) : defaultToolTabs(),
      activeToolId: snapshot?.toolTabs?.length
        ? snapshot.activeToolId ?? snapshot.toolTabs[0].id
        : 'tab-files',
      toolOpen: false,
      gitRepo,
      gitIndex,
      gitHunkState,
      git: computeGit(gitRepo, gitIndex, fileContents, gitHunkState),
      sessions: sessions.length ? sessions : [fresh],
      activeSessionId,
    });
    // A booted container gets the new project's files, never the old tree.
    if (runtimeSnapshot().phase === 'ready') {
      void mountWorkspace(get().fileContents).catch(() => undefined);
    }
    return true;
  },
  renameProject: (id, name) =>
    set((state) => ({
      projects: state.projects.map((p) =>
        p.id === id ? { ...p, name: name.trim() || p.name, updatedAt: Date.now() } : p,
      ),
    })),
  newProject: async (name) => {
    const state = get();
    if (state.loadedProjectId) {
      try {
        await get().saveProjectNow();
      } catch {
        // Storage blocked: continue with the empty project.
      }
    }
    await unloadWorkspace(Object.keys(state.fileContents));
    const id = newProjectId();
    const meta = newProjectMeta(
      id,
      name ?? translate(get().lang, 'project.defaultName'),
    );
    const fresh = newChatSession(meta.name);
    const repo = emptyRepo();
    restoreCheckpoints([]);
    set({
      projectId: id,
      loadedProjectId: id,
      projects: [...state.projects, meta],
      files: [],
      fileContents: {},
      binaryFiles: {},
      fsLog: [],
      openFilePath: null,
      agentPlan: null,
      missionState: null,
      toolTabs: defaultToolTabs(),
      activeToolId: 'tab-files',
      toolOpen: false,
      gitRepo: repo,
      gitIndex: {},
      gitHunkState: {},
      git: emptyGitState(),
      sessions: [fresh],
      activeSessionId: fresh.id,
    });
    try {
      await get().saveProjectNow();
    } catch {
      // The project list is also kept in memory.
    }
    return id;
  },
  agentPlan: null,
  setAgentPlan: (text) => set({ agentPlan: { text, at: Date.now() } }),
  missionState: null,
  setMissionState: (state) => set({ missionState: { ...state, at: Date.now() } }),
  settings: {
    advancedMode: true,
    sendEnter: true,
    suggestions: true,
    sounds: true,
    desktopNotifications: false,
    autoRenew: true,
    keepAlive: true,
    autoArchive: 'never',
    permissionMode: 'ask',
    includeAgents: true,
    transparency: 78,
    reduceMotion: false,
    accent: '',
    interfaceSize: 'compact',
    roleModels: {},
  },
  setSetting: (k, v) =>
    set((s) => ({ settings: { ...s.settings, [k]: v } })),
  restoreBackup: (payload) =>
    set((s) => ({
      settings: payload.settings ? { ...s.settings, ...payload.settings } : s.settings,
      sessions: payload.sessions?.length ? payload.sessions : s.sessions,
      activeSessionId: payload.sessions?.length ? payload.sessions[0].id : s.activeSessionId,
    })),
  hydrate: (payload) =>
    set((s) => {
      const active =
        payload.activeSessionId && payload.sessions.some((x) => x.id === payload.activeSessionId)
          ? payload.activeSessionId
          : payload.sessions[0].id;
      const importedSkills = payload.skills?.length ? payload.skills : undefined;
      const gitRepo = payload.gitRepo ?? s.gitRepo;
      const gitIndex = payload.gitIndex ?? {};
      const gitHunkState = payload.gitHunkState ?? {};
      return {
        sessions: payload.sessions,
        activeSessionId: active,
        settings: payload.settings ? { ...s.settings, ...payload.settings } : s.settings,
        ...(importedSkills
          ? (() => {
              const keep = new Map(s.skills.map((skill) => [skill.id, skill]));
              for (const skill of importedSkills) keep.set(skill.id, skill);
              return { skills: [...keep.values()] };
            })()
          : {}),
        binaryFiles: payload.replace ? payload.binaryFiles ?? {} : payload.binaryFiles ?? s.binaryFiles,
        gitRepo,
        gitIndex,
        gitHunkState,
        git: computeGit(gitRepo, gitIndex, payload.fileContents ?? s.fileContents, gitHunkState),
        ...(payload.fileContents
          ? {
              fileContents: payload.fileContents,
              // An older snapshot may carry contents but no tree: rebuild it.
              files: payload.files?.length ? payload.files : treeFromContents(payload.fileContents),
            }
          : payload.files
            ? { files: payload.files }
            : {}),
      };
    }),
  resetSettings: () => {
    const fresh = newChatSession();
    restoreCheckpoints([]);
    set({
      themeId: 'dark',
      sessions: [fresh],
      activeSessionId: fresh.id,
      files: [],
      fileContents: {},
      binaryFiles: {},
      fsLog: [],
      openFilePath: null,
      git: EMPTY_GIT,
      gitRepo: emptyRepo(),
      gitIndex: {},
      gitHunkState: {},
      integrations: INTEGRATION_CATALOG,
      skills: builtinSkills(),
      activeSkill: null,
      mcp: [], // MCP server settings are session state; no demo servers ship
      usage: EMPTY_USAGE,
      sessionUsage: { context: 0, cost: 0, tokens: 0 },
    });
  },

  mode: 'code',
  setMode: (mode) => set({ mode }),
  drawerOpen: false,
  setDrawer: (drawerOpen) => set({ drawerOpen }),
  drawerPinned: false,
  setDrawerPinned: (drawerPinned) => set({ drawerPinned }),
  paletteOpen: false,
  setPalette: (paletteOpen) => set({ paletteOpen }),

  notifications: [],
  hydrateNotifications: (list) => {
    const sorted = [...list].sort((a, b) => b.at - a.at).slice(0, NOTIFICATION_CAP);
    syncNotificationChrome(unreadCount(sorted));
    set({ notifications: sorted });
  },
  pushNotification: (n) => {
    set((s) => {
      const list = [n, ...s.notifications].slice(0, NOTIFICATION_CAP);
      syncNotificationChrome(unreadCount(list));
      return { notifications: list };
    });
    void persistNotification(n);
    // An explicit opt-in only; the permission is requested when it is enabled.
    if (get().settings.desktopNotifications && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(translate(get().lang, n.titleKey, n.vars), {
          body: n.bodyKey ? translate(get().lang, n.bodyKey, n.vars) : undefined,
          tag: n.id,
        });
      } catch {
        // No notification permission for this origin.
      }
    }
  },
  markNotificationRead: (id) =>
    set((s) => {
      const list = s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
      syncNotificationChrome(unreadCount(list));
      return { notifications: list };
    }),
  markAllNotificationsRead: () => {
    set((s) => {
      const list = s.notifications.map((n) => ({ ...n, read: true }));
      syncNotificationChrome(0);
      for (const n of list) void persistNotification(n);
      return { notifications: list };
    });
  },
  dismissNotification: (id) => {
    set((s) => {
      const list = s.notifications.filter((n) => n.id !== id);
      syncNotificationChrome(unreadCount(list));
      return { notifications: list };
    });
    void deleteStoredNotification(id);
  },
  clearNotifications: () => {
    set({ notifications: [] });
    syncNotificationChrome(0);
    void clearStoredNotifications();
  },
  resolveSessionNotifications: (sessionId) =>
    set((s) => ({
      notifications: s.notifications.map((n) =>
        n.sessionId === sessionId && !n.resolved ? { ...n, resolved: true, read: true } : n,
      ),
    })),

  sessions: [initialSession],
  activeSessionId: initialSession.id,
  setActiveSession: (id) => {
    set({ activeSessionId: id, drawerOpen: false });
    setTimeout(() => drainQueue(get), 0);
  },
  newSession: () => {
    const s = newChatSession(get().projects.find((p) => p.id === get().projectId)?.name);
    set((st) => ({ sessions: [...st.sessions, s], activeSessionId: s.id, drawerOpen: false, toolOpen: false }));
    return s.id;
  },
  closeSession: (id) =>
    set((st) => {
      const rest = st.sessions.filter((s) => s.id !== id);
      const sessions = rest.length ? rest : [newChatSession()];
      return {
        sessions,
        activeSessionId: st.activeSessionId === id ? sessions[sessions.length - 1].id : st.activeSessionId,
      };
    }),
  deleteAllChats: () => {
    const fresh = newChatSession();
    set({ sessions: [fresh], activeSessionId: fresh.id });
  },
  renameSession: (id, title) =>
    set((st) => ({ sessions: st.sessions.map((s) => (s.id === id ? { ...s, title: title || 'Untitled' } : s)) })),
  duplicateSession: (id) => {
    const src = get().sessions.find((s) => s.id === id);
    if (!src) return null;
    const copy: Session = {
      ...src,
      id: uid(),
      title: `${src.title === 'New chat' ? translate(get().lang, 'tab.newChat') : src.title} (${translate(get().lang, 'session.copySuffix')})`,
      status: 'idle',
      queued: [],
      pinned: false,
      archived: false,
      updatedAt: Date.now(),
      messages: src.messages.map((m) =>
        m.kind === 'user'
          ? { ...m, id: uid() }
          : {
              ...m,
              id: uid(),
              turn: {
                ...m.turn,
                id: uid(),
                running: false,
                permission: undefined,
                agent: undefined,
                interrupted: false,
              },
            },
      ),
    };
    set((st) => ({ sessions: [...st.sessions, copy], activeSessionId: copy.id, drawerOpen: false }));
    return copy.id;
  },
  togglePinSession: (id) =>
    set((st) => ({ sessions: st.sessions.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s)) })),
  toggleArchiveSession: (id) =>
    set((st) => {
      const target = st.sessions.find((s) => s.id === id);
      if (!target) return {};
      const archived = !target.archived;
      const sessions = st.sessions.map((s) => (s.id === id ? { ...s, archived, pinned: archived ? false : s.pinned } : s));
      const active = st.activeSessionId === id && archived;
      const fallback = sessions.find((s) => !s.archived && s.id !== id);
      if (active) {
        const fresh = fallback ? null : newChatSession();
        return {
          sessions: fresh ? [...sessions, fresh] : sessions,
          activeSessionId: fallback ? fallback.id : fresh!.id,
        };
      }
      return { sessions };
    }),
  setSessionProject: (id, project) =>
    set((st) => ({ sessions: st.sessions.map((s) => (s.id === id ? { ...s, project: project.trim() } : s)) })),
  moveSession: (id, delta) =>
    set((st) => {
      const index = st.sessions.findIndex((s) => s.id === id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= st.sessions.length) return {};
      const sessions = [...st.sessions];
      const [moved] = sessions.splice(index, 1);
      sessions.splice(target, 0, moved);
      return { sessions };
    }),
  truncateFromMessage: (id) =>
    set((st) => ({
      sessions: st.sessions.map((s) => {
        if (s.id !== st.activeSessionId) return s;
        const index = s.messages.findIndex((m) => m.id === id);
        return index < 0 ? s : touch({ ...s, messages: s.messages.slice(0, index + 1) });
      }),
    })),
  resendFromMessage: (id, text) => {
    get().truncateFromMessage(id);
    get().send(text);
  },
  setDraft: (draft) =>
    set((st) => ({
      sessions: st.sessions.map((s) => (s.id === st.activeSessionId ? { ...s, draft } : s)),
    })),
  setSessionMode: (mode) =>
    set((st) => ({
      sessions: st.sessions.map((s) => (s.id === st.activeSessionId ? { ...s, mode } : s)),
    })),
  setModel: (model) =>
    set((st) => ({
      sessions: st.sessions.map((s) => (s.id === st.activeSessionId ? { ...s, model } : s)),
    })),
  setEffort: (effort) =>
    set((st) => ({
      sessions: st.sessions.map((s) => (s.id === st.activeSessionId ? { ...s, effort } : s)),
    })),

  send: (raw) => {
    const text = raw.trim();
    if (!text) return;
    const command = parseCommand(text);
    if (command) {
      const lang = get().lang;
      switch (command.name) {
        case 'compact':
          get().compactSession();
          return;
        case 'context':
          set({ contextOpen: true });
          return;
        case 'new':
          get().newSession();
          return;
        case 'skills':
          window.location.assign('/settings/skills');
          return;
        case 'mode': {
          const mode = command.args[0] as Mode;
          if (!['build', 'plan', 'mission', 'skills'].includes(mode)) {
            get().toast(translate(lang, 'slash.modeUsage'));
            return;
          }
          get().setSessionMode(mode);
          return;
        }
        case 'model': {
          const id = command.args.join(' ').trim();
          if (!id) {
            get().toast(translate(lang, 'slash.modelUsage'));
            return;
          }
          get().setModel(id);
          return;
        }
        case 'review':
          queueMicrotask(() =>
            get().send(
              'Review the current changes in this project: read the diff, list real problems by file and line, and do not change code unless I ask.',
            ),
          );
          return;
        case 'export':
          void (async () => {
            const state = get();
            const [{ archiveName, buildArchive, downloadArchive }, { exportCheckpoints }] =
              await Promise.all([import('./lib/archive'), import('./lib/checkpoints')]);
            const name = archiveName();
            downloadArchive(
              name,
              buildArchive({
                settings: state.settings,
                activeSessionId: state.activeSessionId,
                sessions: state.sessions,
                checkpoints: exportCheckpoints(),
                files: state.fileContents,
              }),
            );
            state.toast(translate(lang, 'settings.archiveSaved', { name }));
          })();
          return;
        default:
          get().toast(translate(lang, 'slash.unknown', { name: command.name }));
          return;
      }
    }
    const st = get();
    const sid = st.activeSessionId;
    const session = st.sessions.find((s) => s.id === sid);
    if (!session) return;
    if (session.status === 'running') {
      get().enqueue(text);
      return;
    }
    const turnId = uid();
    const userMsg: Message = { id: uid(), role: 'user', kind: 'user', text, at: Date.now() };
    const assistant: AssistantMessage = {
      id: turnId,
      role: 'assistant',
      kind: 'assistant',
      turn: {
        id: turnId,
        blocks: [],
        final: '',
        followUps: [],
        running: true,
        startedAt: Date.now(),
        collapsed: false,
      },
    };
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === sid
          ? touch({
              ...x,
              title: x.title === 'New chat' ? text.slice(0, 42) : x.title,
              status: 'running',
              draft: '',
              messages: [...x.messages, userMsg, assistant],
            })
          : x,
      ),
    }));

    const token = ++runToken;
    const mode = session.mode;
    void (async () => {
      // Real providers are attempted whenever they are not mocked. When no
      // model passes its probe, the turn shows a clear error instead of a
      // pretend demo answer.
      if (!isMockMode()) {
        if (token !== runToken) return;
        // Snapshot the project before the agent can touch it.
        const checkpoint = captureCheckpoint(
          sid,
          translate(get().lang, 'checkpoint.label'),
          get().fileContents,
        );
        set((s) => ({
          sessions: patchTurn(s.sessions, sid, turnId, (t) => {
            t.checkpoint = {
              id: checkpoint.id,
              label: checkpoint.label,
              files: Object.keys(checkpoint.files).length,
            };
          }),
        }));
        await runLive(
          sid,
          turnId,
          text,
          mode,
          session.model,
          token,
          set,
          get,
          undefined,
          toHistory(session.messages, session.compaction),
        );
        return;
      }
      if (token !== runToken) return;
      const { buildScenario } = await import('./lib/mock/scenario');
      if (token !== runToken) return;
      const demoCheckpoint = captureCheckpoint(
        sid,
        translate(get().lang, 'checkpoint.label'),
        get().fileContents,
      );
      set((s) => ({
        sessions: patchTurn(s.sessions, sid, turnId, (t) => {
          t.checkpoint = {
            id: demoCheckpoint.id,
            label: demoCheckpoint.label,
            files: Object.keys(demoCheckpoint.files).length,
          };
        }),
      }));
      void runScenario(sid, turnId, buildScenario(text, mode, get().lang), token, set, get);
    })();
  },

  stop: () => {
    runToken++;
    liveControllers.forEach((controller) => controller.abort());
    liveControllers.clear();
    const st = get();
    const sid = st.activeSessionId;
    const session = st.sessions.find((s) => s.id === sid);
    const turn = session ? lastAssistant(session) : undefined;
    permissionWaiters.clear();
    if (!session || !turn || !turn.running) return;
    set((s) => ({
      sessions: patchTurn(s.sessions, sid, turn.id, (t) => {
        t.running = false;
        t.stopped = true;
        t.collapsed = true;
        t.durationMs = Date.now() - t.startedAt;
        t.permission = undefined;
        t.blocks.forEach((b) => {
          if (b.type === 'group') {
            b.group.done = true;
            b.group.actions.forEach((a) => (a.status = 'done'));
          }
        });
      }).map((x) => (x.id === sid ? { ...x, status: 'idle' as const } : x)),
    }));
    get().toast('Run stopped');
  },

  resumeTurn: (turnId) => {
    const st = get();
    const sid = st.activeSessionId;
    const session = st.sessions.find((s) => s.id === sid);
    const message = session?.messages.find(
      (m): m is AssistantMessage => m.kind === 'assistant' && m.turn.id === turnId,
    );
    if (!session || !message || !message.turn.agent || message.turn.running) return;
    const agent = message.turn.agent;
    const token = ++runToken;
    set((s) => ({
      sessions: patchTurn(s.sessions, sid, turnId, (t) => {
        t.running = true;
        t.interrupted = false;
        t.final = '';
        t.error = undefined;
        t.permission = undefined;
        t.collapsed = false;
        t.startedAt = Date.now();
        t.durationMs = undefined;
      }).map((x) => (x.id === sid ? { ...x, status: 'running' as const } : x)),
    }));
    void runLive(sid, turnId, '', session.mode, session.model, token, set, get, agent);
  },

  respondPermission: (decision) => {
    const st = get();
    const session = st.sessions.find((s) => s.id === st.activeSessionId);
    const turn = session ? lastAssistant(session) : undefined;
    if (!session || !turn || !turn.permission) return;
    const perm = turn.permission;
    // "Allow always" stores the real rule key for this chat session, so the
    // next call with the same tool and target is not asked again.
    if (decision === 'allow-always' && canRemember(perm.risk)) {
      const key = ruleFromPermission(perm);
      if (key) allowRule(session.id, key);
    }
    set((s) => ({
      sessions: patchTurn(s.sessions, session.id, turn.id, (t) => {
        if (t.permission) t.permission.decision = decision;
      }).map((x) => (x.id === session.id ? { ...x, status: 'running' as const } : x)),
    }));
    permissionWaiters.get(perm.id)?.(decision);
    permissionWaiters.delete(perm.id);
  },

  toggleTurn: (turnId, collapsed) =>
    set((st) => ({
      sessions: st.sessions.map((s) =>
        s.id === st.activeSessionId
          ? { ...s, messages: s.messages.map((m) => (m.kind === 'assistant' && m.turn.id === turnId ? { ...m, turn: { ...m.turn, collapsed } } : m)) }
          : s,
      ),
    })),

  toolTabs: [
    { id: 'tab-launcher', kind: 'launcher', title: 'New tab' },
    { id: 'tab-files', kind: 'files', title: 'Files' },
  ],
  activeToolId: 'tab-files',
  toolOpen: false,
  openTool: (kind, path) => {
    const existing = get().toolTabs.find((t) => t.kind === kind && (!path || t.path === path));
    if (existing) {
      set({ activeToolId: existing.id, toolOpen: true });
      return;
    }
    const titles: Record<ToolTabKind, string> = {
      launcher: 'New tab',
      files: 'Files',
      browser: 'Browser',
      terminal: 'Terminal',
      overview: 'Overview',
      changes: 'Changes',
      plan: 'Plan',
      editor: path?.split('/').pop() ?? 'Editor',
      preview: 'Preview',
    };
    const tab: ToolTab = { id: uid(), kind, title: titles[kind], path };
    set((s) => ({ toolTabs: [...s.toolTabs, tab], activeToolId: tab.id, toolOpen: true }));
    if (kind === 'editor' && path) get().openFile(path);
  },
  closeTool: (id) =>
    set((s) => {
      const rest = s.toolTabs.filter((t) => t.id !== id);
      if (!rest.length) return { toolTabs: s.toolTabs, activeToolId: s.activeToolId };
      return {
        toolTabs: rest,
        activeToolId: s.activeToolId === id ? rest[rest.length - 1].id : s.activeToolId,
      };
    }),
  setActiveTool: (activeToolId) => set({ activeToolId }),
  setToolOpen: (toolOpen) => set({ toolOpen }),
  dockOpen: false,
  setDockOpen: (dockOpen) => set({ dockOpen }),
  dockHeight: 35,
  setDockHeight: (dockHeight) => set({ dockHeight }),

  files: [],
  fileContents: {},
  binaryFiles: {},
  fsLog: [],
  logFs: (op, path) => set((s) => ({ fsLog: pushLog(s.fsLog, op, path) })),
  openFilePath: null,
  openFile: (path) => {
    set({ openFilePath: path });
    get().openTool('editor', path);
  },
  createFile: (path) => {
    if (findNode(get().files, path)) return;
    const contents = get().fileContents[path] ?? '';
    void syncFile(path, contents);
    set((s) => {
      const next = { ...s.fileContents, [path]: contents };
      return {
        files: insertFile(s.files, path, 'A'),
        fileContents: next,
        openFilePath: path,
        fsLog: pushLog(s.fsLog, 'create', path),
        git: gitFor(s, next),
      };
    });
  },
  createFolder: (path) => {
    if (findNode(get().files, path)) return;
    set((s) => ({
      files: insertDir(s.files, path),
      fsLog: pushLog(s.fsLog, 'mkdir', path),
    }));
  },
  addFiles: (entries) => {
    if (!entries.length) return;
    set((s) => {
      let tree = s.files;
      const contents = { ...s.fileContents };
      const binary = { ...s.binaryFiles };
      let log = s.fsLog;
      for (const entry of entries) {
        if ('text' in entry) {
          contents[entry.path] = entry.text;
          delete binary[entry.path];
          tree = insertFile(tree, entry.path, s.fileContents[entry.path] === undefined ? 'A' : 'M');
        } else {
          binary[entry.path] = entry.binary;
          tree = insertFile(tree, entry.path, 'A');
        }
        log = pushLog(log, 'upload', entry.path);
        if ('text' in entry) void syncFile(entry.path, entry.text);
      }
      return { files: tree, fileContents: contents, binaryFiles: binary, fsLog: log, git: gitFor(s, contents) };
    });
  },
  renamePath: (from, to) => {
    const state = get();
    const node = findNode(state.files, from);
    if (!node || findNode(state.files, to)) return;
    const contents: Record<string, string> = {};
    for (const [path, text] of Object.entries(state.fileContents)) {
      if (path === from || path.startsWith(`${from}/`)) {
        contents[`${to}${path.slice(from.length)}`] = text;
      } else {
        contents[path] = text;
      }
    }
    const binary: Record<string, { size: number; type: string; data: string }> = {};
    for (const [path, blob] of Object.entries(state.binaryFiles)) {
      if (path === from || path.startsWith(`${from}/`)) {
        binary[`${to}${path.slice(from.length)}`] = blob;
      } else {
        binary[path] = blob;
      }
    }
    const moved = subtreePaths(state.files, from);
    const oldPaths = [...moved.files, from];
    void removeProjectFiles(state.projectId, oldPaths);
    for (const path of moved.files) {
      const next = `${to}${path.slice(from.length)}`;
      void removeFile(path);
      void syncFile(next, contents[next] ?? '');
    }
    set((s) => ({
      files: renameAt(s.files, from, to),
      fileContents: contents,
      binaryFiles: binary,
      openFilePath: s.openFilePath === from || s.openFilePath?.startsWith(`${from}/`)
        ? `${to}${s.openFilePath.slice(from.length)}`
        : s.openFilePath,
      toolTabs: s.toolTabs.map((tab) =>
        tab.kind === 'editor' && tab.path && (tab.path === from || tab.path.startsWith(`${from}/`))
          ? { ...tab, path: `${to}${tab.path.slice(from.length)}`, title: `${to}`.split('/').pop() ?? tab.title }
          : tab,
      ),
      fsLog: pushLog(s.fsLog, 'rename', `${from} → ${to}`),
      git: gitFor(s, contents),
    }));
  },
  duplicatePath: (path) => {
    const state = get();
    const node = findNode(state.files, path);
    if (!node) return undefined;
    const taken = new Set(Object.keys(state.fileContents));
    for (const key of Object.keys(state.binaryFiles)) taken.add(key);
    const target = uniquePath(path, taken);
    const entries: UploadEntry[] = [];
    const files = subtreePaths(state.files, path).files;
    if (node.type === 'file') files.push(path);
    for (const file of files) {
      const next = `${target}${file.slice(path.length)}`;
      const text = state.fileContents[file];
      if (text !== undefined) entries.push({ path: next, text, size: text.length });
      const blob = state.binaryFiles[file];
      if (blob) entries.push({ path: next, binary: blob });
    }
    if (node.type === 'dir' && !entries.length) get().createFolder(target);
    get().addFiles(entries);
    get().logFs('duplicate', `${path} → ${target}`);
    return target;
  },
  deletePath: (path) => {
    const state = get();
    const node = findNode(state.files, path);
    if (!node) return;
    const scope = subtreePaths(state.files, path);
    const files = node.type === 'file' ? [path, ...scope.files] : scope.files;
    const prefix = `${path}/`;
    const contents = { ...state.fileContents };
    const binary = { ...state.binaryFiles };
    for (const key of Object.keys(contents)) {
      if (key === path || key.startsWith(prefix)) delete contents[key];
    }
    for (const key of Object.keys(binary)) {
      if (key === path || key.startsWith(prefix)) delete binary[key];
    }
    void removeProjectFiles(state.projectId, files);
    for (const file of files) void removeFile(file);
    set((s) => ({
      files: removeAt(s.files, path),
      fileContents: contents,
      binaryFiles: binary,
      openFilePath: s.openFilePath === path || s.openFilePath?.startsWith(prefix) ? null : s.openFilePath,
      toolTabs: s.toolTabs.filter(
        (tab) => !(tab.kind === 'editor' && tab.path && (tab.path === path || tab.path.startsWith(prefix))),
      ),
      fsLog: pushLog(s.fsLog, 'delete', path),
      git: gitFor(s, contents),
    }));
  },
  applyTemplate: (template) => {
    set((s) => {
      let tree = s.files;
      const contents = { ...s.fileContents };
      let log = s.fsLog;
      for (const [path, text] of Object.entries(template.files)) {
        const isNew = s.fileContents[path] === undefined;
        contents[path] = text;
        tree = insertFile(tree, path, isNew ? 'A' : 'M');
        log = pushLog(log, 'template', path);
        void syncFile(path, text);
      }
      const session = newChatSession(s.projects.find((p) => p.id === s.projectId)?.name);
      session.title = template.name;
      return {
        files: tree,
        fileContents: contents,
        fsLog: log,
        git: gitFor(s, contents),
        sessions: [...s.sessions, session],
        activeSessionId: session.id,
        openFilePath: 'index.html',
        toolOpen: false,
      };
    });
    return template.name;
  },
  saveFile: (path, content) =>
    set((s) => {
      const walk = (nodes: FileNode[]): FileNode[] =>
        nodes.map((n) =>
          n.path === path && n.type === 'file'
            ? { ...n, status: n.status ?? 'M' }
            : n.children
              ? { ...n, children: walk(n.children) }
              : n,
        );
      void syncFile(path, content);
      const contents = { ...s.fileContents, [path]: content };
      return {
        fileContents: contents,
        files: walk(s.files),
        fsLog: pushLog(s.fsLog, 'save', path),
        git: gitFor(s, contents),
      };
    }),

  enqueue: (text) => {
    const value = text.trim();
    if (!value) return;
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === s.activeSessionId ? touch({ ...x, queued: [...x.queued, value] }) : x,
      ),
    }));
  },
  removeQueued: (index) =>
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === s.activeSessionId
          ? touch({ ...x, queued: x.queued.filter((_, i) => i !== index) })
          : x,
      ),
    })),

  writeProjectFile: (path, contents) =>
    set((s) => {
      if (s.fileContents[path] === contents) return {};
      void syncFile(path, contents);
      recordWrite(s.projectId, path, contents);
      const known = s.fileContents[path] !== undefined;
      const next = { ...s.fileContents, [path]: contents };
      return {
        fileContents: next,
        files: known ? insertPath(s.files, path, 'M') : insertPath(s.files, path, 'A'),
        git: gitFor(s, next),
      };
    }),

  dismissRecovery: (turnId) =>
    set((s) => ({
      sessions: patchTurn(s.sessions, s.activeSessionId, turnId, (t) => {
        t.recovery = undefined;
      }),
    })),

  restoreCheckpoint: (turnId, scope) => {
    const state = get();
    const sid = state.activeSessionId;
    const session = state.sessions.find((s) => s.id === sid);
    if (!session) return;
    const message = session.messages.find(
      (m) => m.kind === 'assistant' && m.turn.id === turnId,
    );
    const checkpointId = message && message.kind === 'assistant' ? message.turn.checkpoint?.id : undefined;
    const record = checkpointId ? getCheckpoint(checkpointId) : undefined;
    if (!record) return;
    const files = record.files;
    const removed = Object.keys(state.fileContents).filter((path) => !(path in files));

    if (scope === 'code' || scope === 'both') {
      // The agent reads the project FS, not the store: a file created after the
      // checkpoint has to disappear there too or the next turn still sees it.
      void removeProjectFiles(state.projectId, removed);
      for (const path of removed) {
        void removeFile(path);
      }
      for (const [path, contents] of Object.entries(files)) {
        void syncFile(path, contents);
      }
    }

    set((s) => {
      const sessions = s.sessions.map((x) => {
        if (x.id !== sid) return x;
        let messages = x.messages;
        if (scope === 'chat' || scope === 'both') {
          const index = messages.findIndex((m) => m.kind === 'assistant' && m.turn.id === turnId);
          if (index >= 0) {
            const cut = index > 0 && messages[index - 1].kind === 'user' ? index - 1 : index;
            messages = messages.slice(0, cut);
          }
        }
        const turns = messages.map((m) =>
          m.kind === 'assistant' && m.turn.recovery
            ? { ...m, turn: { ...m.turn, recovery: undefined } }
            : m,
        );
        return touch({ ...x, messages: turns });
      });
      const codeRestored = scope === 'code' || scope === 'both';
      return {
        sessions,
        ...(codeRestored
          ? { files: treeFromContents(files), fileContents: { ...files }, git: gitFor(s, files) }
          : {}),
      };
    });
    if (scope !== 'chat') {
      state.toast(
        translate(state.lang, 'checkpoint.restored', { count: Object.keys(files).length }),
      );
    }
  },

  git: EMPTY_GIT,
  gitRepo: emptyRepo(),
  gitIndex: {},
  gitHunkState: {},
  stageFile: (path) =>
    set((s) => {
      const entry = s.fileContents[path] === undefined ? null : s.fileContents[path];
      const index = { ...s.gitIndex, [path]: entry };
      const states = { ...s.gitHunkState, [path]: {} };
      return { gitIndex: index, gitHunkState: states, git: computeGit(s.gitRepo, index, s.fileContents, states) };
    }),
  unstageFile: (path) =>
    set((s) => {
      const index = { ...s.gitIndex };
      delete index[path];
      const states = { ...s.gitHunkState };
      delete states[path];
      return { gitIndex: index, gitHunkState: states, git: computeGit(s.gitRepo, index, s.fileContents, states) };
    }),
  stageAll: (v) =>
    set((s) => {
      if (!v) {
        return { gitIndex: {}, gitHunkState: {}, git: computeGit(s.gitRepo, {}, s.fileContents, {}) };
      }
      const index: Record<string, string | null> = {};
      for (const file of s.git.files) {
        index[file.path] = file.status === 'D' ? null : s.fileContents[file.path] ?? '';
      }
      return { gitIndex: index, gitHunkState: {}, git: computeGit(s.gitRepo, index, s.fileContents, {}) };
    }),
  acceptHunk: (path, hunkId) =>
    set((s) => {
      const head = headContents(s.gitRepo)[path] ?? '';
      const working = s.fileContents[path] ?? '';
      const hunks = diffHunks(head, working);
      const accepted = new Set(
        Object.entries(s.gitHunkState[path] ?? {})
          .filter(([, value]) => value === 'accepted')
          .map(([key]) => key),
      );
      accepted.add(hunkId);
      const staged = applyHunks(head, hunks, (hunk) => accepted.has(hunk.id));
      const index = { ...s.gitIndex };
      if (staged === head) delete index[path];
      else index[path] = staged;
      const states = {
        ...s.gitHunkState,
        [path]: { ...(s.gitHunkState[path] ?? {}), [hunkId]: 'accepted' as const },
      };
      return { gitIndex: index, gitHunkState: states, git: computeGit(s.gitRepo, index, s.fileContents, states) };
    }),
  rejectHunk: (path, hunkId) => {
    const s = get();
    const head = headContents(s.gitRepo)[path] ?? '';
    const working = s.fileContents[path] ?? '';
    const hunks = diffHunks(head, working);
    const previous = s.gitHunkState[path] ?? {};
    const rejected = new Set(
      Object.entries(previous)
        .filter(([, value]) => value === 'rejected')
        .map(([key]) => key),
    );
    rejected.add(hunkId);
    const accepted = new Set(
      Object.entries(previous)
        .filter(([, value]) => value === 'accepted')
        .map(([key]) => key),
    );
    // Rejecting a hunk puts the HEAD lines back in the working file.
    const nextWorking = applyHunks(head, hunks, (hunk) => !rejected.has(hunk.id));
    const contents = { ...s.fileContents, [path]: nextWorking };
    void syncFile(path, nextWorking);
    const index = { ...s.gitIndex };
    const staged = applyHunks(head, hunks, (hunk) => accepted.has(hunk.id));
    if (staged === head) delete index[path];
    else index[path] = staged;
    const states = { ...s.gitHunkState, [path]: { ...previous, [hunkId]: 'rejected' as const } };
    set({
      fileContents: contents,
      gitIndex: index,
      gitHunkState: states,
      git: computeGit(s.gitRepo, index, contents, states),
    });
  },
  acceptAll: () =>
    set((s) => {
      const index: Record<string, string | null> = { ...s.gitIndex };
      const states: Record<string, Record<string, 'accepted' | 'rejected'>> = { ...s.gitHunkState };
      for (const file of s.git.files) {
        index[file.path] = file.status === 'D' ? null : s.fileContents[file.path] ?? '';
        states[file.path] = {};
      }
      return { gitIndex: index, gitHunkState: states, git: computeGit(s.gitRepo, index, s.fileContents, states) };
    }),
  discardPath: (path) => {
    const s = get();
    const head = headContents(s.gitRepo);
    const content = head[path];
    const contents = { ...s.fileContents };
    let tree = s.files;
    if (content === undefined) {
      delete contents[path];
      tree = removeAt(tree, path);
      void removeFile(path);
      void removeProjectFiles(s.projectId, [path]);
    } else {
      contents[path] = content;
      tree = insertFile(tree, path, 'M');
      void syncFile(path, content);
    }
    const index = { ...s.gitIndex };
    delete index[path];
    const states = { ...s.gitHunkState };
    delete states[path];
    set({ files: tree, fileContents: contents, gitIndex: index, gitHunkState: states, git: computeGit(s.gitRepo, index, contents, states) });
  },
  commitLocal: async (msg) => {
    const s = get();
    const head = headContents(s.gitRepo);
    const stagedPaths = Object.keys(s.gitIndex).filter(
      (path) => (s.gitIndex[path] ?? undefined) !== head[path],
    );
    if (!stagedPaths.length || !msg.trim()) return null;
    const tree = { ...head };
    for (const path of stagedPaths) {
      const value = s.gitIndex[path];
      if (value === null) delete tree[path];
      else tree[path] = value;
    }
    const { repo, commit } = await commitFiles(s.gitRepo, tree, { message: msg.trim() });
    set({ gitRepo: repo, gitIndex: {}, gitHunkState: {}, git: computeGit(repo, {}, get().fileContents, {}) });
    return commit.sha;
  },
  createBranch: (name) =>
    set((s) => {
      const trimmed = name.trim();
      if (!trimmed || s.gitRepo.branches[trimmed] !== undefined) return {};
      const repo = { ...s.gitRepo, branches: { ...s.gitRepo.branches, [trimmed]: s.gitRepo.head } };
      return { gitRepo: repo, git: computeGit(repo, s.gitIndex, s.fileContents, s.gitHunkState) };
    }),
  checkout: (branch) => {
    const s = get();
    if (s.gitRepo.branches[branch] === undefined) return;
    if (isDirty(s.gitRepo, s.fileContents)) {
      s.toast(translate(s.lang, 'git.checkoutDirty'));
      return;
    }
    const contents = branchContents(s.gitRepo, branch);
    applyWorkingTree(s, contents);
    const repo = { ...s.gitRepo, branch, head: s.gitRepo.branches[branch] ?? null };
    set({
      files: treeFromContents(contents),
      fileContents: contents,
      binaryFiles: {},
      openFilePath: null,
      gitRepo: repo,
      gitIndex: {},
      gitHunkState: {},
      git: computeGit(repo, {}, contents, {}),
    });
  },
  deleteBranch: (name) =>
    set((s) => {
      if (name === s.gitRepo.branch || s.gitRepo.branches[name] === undefined) return {};
      const branches = { ...s.gitRepo.branches };
      delete branches[name];
      const repo = { ...s.gitRepo, branches };
      return { gitRepo: repo, git: computeGit(repo, s.gitIndex, s.fileContents, s.gitHunkState) };
    }),
  applyRemote: async (files, meta) => {
    const s = get();
    applyWorkingTree(s, files);
    const message =
      meta.mode === 'import'
        ? `Import ${meta.owner}/${meta.repo}@${meta.branch}`
        : `Pull ${meta.owner}/${meta.repo}@${meta.branch}`;
    const base = meta.mode === 'import' ? { ...emptyRepo(), branch: meta.branch } : s.gitRepo;
    const { repo, commit } = await commitFiles(base, files, { message });
    const next: GitRepo = {
      ...repo,
      branch: meta.branch,
      head: commit.sha,
      branches: { ...repo.branches, [meta.branch]: commit.sha },
      base: meta.sha,
    };
    set({
      files: treeFromContents(files),
      fileContents: files,
      binaryFiles: {},
      openFilePath: null,
      gitRepo: next,
      gitIndex: {},
      gitHunkState: {},
      git: computeGit(next, {}, files, {}),
    });
  },

  integrations: INTEGRATION_CATALOG,
  connectIntegration: (id, account) =>
    set((s) => ({
      integrations: s.integrations.map((i) =>
        i.id === id
          ? {
              ...i,
              category: 'connected',
              accounts: [
                ...i.accounts,
                { id: uid(), name: account || `${i.name} account`, connectedAt: new Date().toISOString().slice(0, 10), status: 'ok' },
              ],
            }
          : i,
      ),
    })),
  disconnectAccount: (id, accountId) =>
    set((s) => ({
      integrations: s.integrations.map((i) =>
        i.id === id
          ? {
              ...i,
              accounts: i.accounts.filter((a) => a.id !== accountId),
              category: i.accounts.length <= 1 ? ('popular' as const) : i.category,
            }
          : i,
      ),
    })),
  skills: builtinSkills(),
  setSkills: (skills) => set({ skills }),
  activeSkill: null,
  toggleSkill: (id) =>
    set((s) => {
      const skills = s.skills.map((k) =>
        k.id === id ? { ...k, enabled: !k.enabled } : k,
      );
      void saveSkills(skills);
      return { skills };
    }),
  addSkill: (name, description, body) =>
    set((s) => {
      const skills = [
        {
          id: name,
          name,
          description,
          enabled: true,
          scope: 'project' as const,
          used: 0,
          body: body ?? `# ${name}\n\n${description}`,
          source: 'user' as const,
          installedAt: Date.now(),
        },
        ...s.skills.filter((k) => k.id !== name),
      ];
      void saveSkills(skills);
      return { skills, activeSkill: name };
    }),
  installSkill: (skill) =>
    set((s) => {
      const skills = [skill, ...s.skills.filter((k) => k.id !== skill.id)];
      void saveSkills(skills);
      return { skills };
    }),
  updateSkill: (id, patch) =>
    set((s) => {
      const skills = s.skills.map((k) => (k.id === id ? { ...k, ...patch } : k));
      void saveSkills(skills);
      return { skills };
    }),
  removeSkill: (id) =>
    set((s) => {
      // A built-in is disabled and left in Discover instead of disappearing.
      const builtin = builtinSkills().find((k) => k.id === id);
      const skills = builtin
        ? s.skills.map((k) => (k.id === id ? { ...builtin } : k))
        : s.skills.filter((k) => k.id !== id);
      void saveSkills(skills);
      return { skills, activeSkill: s.activeSkill === id ? null : s.activeSkill };
    }),
  markSkillUsed: (id) =>
    set((s) => {
      const skills = s.skills.map((k) => (k.id === id ? { ...k, used: k.used + 1 } : k));
      void saveSkills(skills);
      return { skills };
    }),
  setActiveSkill: (activeSkill) => set({ activeSkill }),
  contextOpen: false,
  setContextOpen: (contextOpen) => set({ contextOpen }),
  compactSession: async () => {
    const state = get();
    const session = state.sessions.find((s) => s.id === state.activeSessionId);
    if (!session) return;
    if (session.status === 'running') {
      state.toast(translate(state.lang, 'slash.busy'));
      return;
    }
    if (session.messages.length < 2) {
      state.toast(translate(state.lang, 'slash.nothingToCompact'));
      return;
    }
    let text = buildSummary(session.messages);
    // Past ~70% of the window a model-written summary is worth one request;
    // the deterministic summary stays as the fallback on any failure.
    const lastTurn = [...session.messages]
      .reverse()
      .find((m): m is AssistantMessage => m.kind === 'assistant' && Boolean(m.turn.context));
    const percent = contextBreakdown(lastTurn?.turn.context).percent;
    if (percent >= SUMMARY_THRESHOLD && !isMockMode()) {
      const { summarizeConversation } = await import('./lib/agentClient.local');
      const written = await summarizeConversation({
        messages: session.messages,
        lang: state.lang,
        model: session.model,
      });
      if (written) text = written;
    }
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === session.id
          ? { ...x, compaction: { text, upTo: x.messages.length, at: Date.now() } }
          : x,
      ),
    }));
    state.toast(translate(state.lang, 'slash.compacted'));
  },
  clearCompaction: () => {
    const state = get();
    set((s) => ({
      sessions: s.sessions.map((x) =>
        x.id === state.activeSessionId ? { ...x, compaction: undefined } : x,
      ),
    }));
    state.toast(translate(state.lang, 'slash.compactionCleared'));
  },
  globalInstructions:
    typeof localStorage === 'undefined' ? '' : localStorage.getItem('fc.instructions') ?? '',
  setGlobalInstructions: (text) => {
    try {
      localStorage.setItem('fc.instructions', text);
    } catch {
      // storage unavailable
    }
    set({ globalInstructions: text });
  },
  mcp: [],
  toggleMcp: (id) =>
    set((s) => ({
      mcp: s.mcp.map((m) => (m.id === id ? { ...m, status: m.status === 'disabled' ? 'connected' : 'disabled' } : m)),
    })),
  toggleMcpTool: (serverId, tool) =>
    set((s) => ({
      mcp: s.mcp.map((m) =>
        m.id === serverId
          ? { ...m, tools: m.tools.map((t) => (t.name === tool ? { ...t, enabled: !t.enabled } : t)) }
          : m,
      ),
    })),
  addMcpServer: (input) => {
    const id = uid();
    const url = input.url.trim();
    const server: McpServer = {
      id,
      name: input.name.trim() || 'MCP server',
      url,
      command: url,
      transport: input.transport === 'sse' ? 'SSE' : 'HTTP',
      status: 'connecting',
      tools: [],
      headerName: input.headerName?.trim() || undefined,
      policy: input.policy ?? 'ask',
    };
    // The token lives in sessionStorage only; the profile keeps its name.
    if (input.headerValue) saveMcpHeader(id, input.headerValue);
    set((s) => ({ mcp: [...s.mcp, server] }));
    void get().testMcp(id);
    return id;
  },
  updateMcpServer: (id, patch) =>
    set((s) => ({
      mcp: s.mcp.map((m) =>
        m.id === id
          ? {
              ...m,
              ...patch,
              command: patch.url ?? m.command,
              // A new URL invalidates the tools the old endpoint advertised.
              tools: patch.url && patch.url !== m.url ? [] : m.tools,
            }
          : m,
      ),
    })),
  removeMcpServer: (id) =>
    set((s) => ({ mcp: s.mcp.filter((m) => m.id !== id) })),
  testMcp: async (id) => {
    const server = get().mcp.find((m) => m.id === id);
    if (!server) return { ok: false, latencyMs: 0, error: 'Unknown server' };
    if (!server.url) return { ok: false, latencyMs: 0, error: 'This server has no URL' };
    const wasDisabled = server.status === 'disabled';
    set((s) => ({
      mcp: s.mcp.map((m) => (m.id === id ? { ...m, status: wasDisabled ? 'disabled' : 'connecting', lastError: undefined } : m)),
    }));
    const header = readMcpHeader(id);
    const result = await testMcpServer(server, {
      header: header ? { name: server.headerName || 'Authorization', value: header } : undefined,
    });
    set((s) => ({
      mcp: s.mcp.map((m) => {
        if (m.id !== id) return m;
        const previous = new Map(m.tools.map((tool) => [tool.name, tool]));
        const tools = result.ok
          ? (result.tools ?? []).map((tool) => ({
              name: tool.name,
              description: tool.description,
              inputSchema: tool.inputSchema,
              readOnly: tool.readOnly,
              enabled: previous.get(tool.name)?.enabled ?? true,
              policy: previous.get(tool.name)?.policy,
            }))
          : m.tools;
        return {
          ...m,
          status: result.ok ? (m.status === 'disabled' ? 'disabled' : 'connected') : 'error',
          tools,
          latencyMs: result.latencyMs,
          lastError: result.error,
          lastTestedAt: Date.now(),
          protocolVersion: result.protocolVersion,
        };
      }),
    }));
    return { ok: result.ok, latencyMs: result.latencyMs, tools: result.tools?.length, error: result.error };
  },
  setMcpPolicy: (id, policy) =>
    set((s) => ({ mcp: s.mcp.map((m) => (m.id === id ? { ...m, policy } : m)) })),
  setMcpToolPolicy: (serverId, tool, policy) =>
    set((s) => ({
      mcp: s.mcp.map((m) =>
        m.id === serverId
          ? { ...m, tools: m.tools.map((t) => (t.name === tool ? { ...t, policy } : t)) }
          : m,
      ),
    })),
  importMcp: (json) => {
    const parsed = parseMcpServersJson(json);
    for (const draft of parsed.servers) {
      get().addMcpServer({
        name: draft.name,
        url: draft.url,
        transport: draft.transport,
        headerName: draft.header?.name,
        headerValue: draft.header?.value,
        policy: 'ask',
      });
    }
    return { added: parsed.servers.length, skipped: parsed.skipped };
  },

  usage: EMPTY_USAGE,
  sessionUsage: { context: 0, cost: 0, tokens: 0 },
  toasts: [],
  toast: (text, action, onAction) => {
    const id = uid();
    set((s) => ({ toasts: [...s.toasts, { id, text, action, onAction }] }));
    setTimeout(() => get().dismissToast(id), 4000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  seek: null,
  setSeek: (seek) => set({ seek }),
  activityFilter: 'all',
  setActivityFilter: (activityFilter) => set({ activityFilter }),
}));

async function runScenario(
  sid: string,
  turnId: string,
  steps: ScenarioStep[],
  token: number,
  set: (fn: (s: AppStore) => Partial<AppStore>) => void,
  get: () => AppStore,
) {
  const alive = () => token === runToken;

  const streamText = async (text: string) => {
    const blockId = uid();
    set((s) => ({
      sessions: patchTurn(s.sessions, sid, turnId, (t) => {
        t.blocks.push({ type: 'text', id: blockId, text: '' });
      }),
    }));
    const words = text.split(' ');
    for (let i = 0; i < words.length; i++) {
      if (!alive()) return;
      set((s) => ({
        sessions: patchTurn(s.sessions, sid, turnId, (t) => {
          const b = t.blocks.find((x) => x.id === blockId);
          if (b && b.type === 'text') b.text = b.text ? `${b.text} ${words[i]}` : words[i];
        }),
      }));
      await sleep(rand(18, 42));
    }
  };

  const runGroup = async (actions: [ToolKind, string, string][]) => {
    const groupId = uid();
    set((s) => ({
      sessions: patchTurn(s.sessions, sid, turnId, (t) => {
        t.blocks.push({
          type: 'group',
          id: groupId,
          group: {
            id: groupId,
            done: false,
            actions: [{ id: `${groupId}-0`, kind: actions[0][0], label: actions[0][1], value: actions[0][2], status: 'running' }],
          },
        });
      }),
    }));
    for (let i = 0; i < actions.length; i++) {
      await sleep(rand(420, 760));
      if (!alive()) return;
      const next = actions[i + 1];
      set((s) => ({
        sessions: patchTurn(s.sessions, sid, turnId, (t) => {
          const b = t.blocks.find((x) => x.id === groupId);
          if (!b || b.type !== 'group') return;
          const cur = b.group.actions[b.group.actions.length - 1];
          if (cur) cur.status = 'done';
          if (next) {
            b.group.actions.push({ id: `${groupId}-${i + 1}`, kind: next[0], label: next[1], value: next[2], status: 'running' });
          } else {
            b.group.done = true;
          }
        }),
        sessionUsage: {
          context: Math.min(96, s.sessionUsage.context + 1),
          cost: Number((s.sessionUsage.cost + 0.03).toFixed(2)),
          tokens: s.sessionUsage.tokens + Math.floor(rand(2, 9)),
        },
      }));
    }
    await sleep(rand(140, 260));
  };

  for (const step of steps) {
    if (!alive()) return;
    if (step.k === 'text') {
      await streamText(step.text);
      await sleep(220);
    } else if (step.k === 'group') {
      await runGroup(step.actions);
    } else if (step.k === 'checkpoint') {
      // checkpoint already attached to the turn
      await sleep(120);
    } else if (step.k === 'permission') {
      const perm: Permission = { id: uid(), action: step.action, command: step.command, risk: step.risk };
      set((s) => ({
        sessions: patchTurn(s.sessions, sid, turnId, (t) => {
          t.permission = perm;
        }).map((x) => (x.id === sid ? { ...x, status: 'waiting' as const } : x)),
      }));
      if (get().activeSessionId !== sid) get().toast('Permission needed in another session');
      const decision = await new Promise<'allow-once' | 'allow-always' | 'deny'>((resolve) => {
        permissionWaiters.set(perm.id, resolve);
      });
      if (!alive()) return;
      if (decision === 'deny') {
        set((s) => ({
          sessions: patchTurn(s.sessions, sid, turnId, (t) => {
            t.permission = t.permission ? { ...t.permission, decision } : undefined;
          }),
        }));
        await streamText(get().lang === 'ar' ? 'حسناً، لن أشغّل هذا الأمر.' : "Understood — I won't run that command.");
        set((s) => ({
          sessions: patchTurn(s.sessions, sid, turnId, (t) => {
            t.running = false;
            t.collapsed = true;
            t.durationMs = Date.now() - t.startedAt;
            t.followUps = [];
          }).map((x) => (x.id === sid ? { ...x, status: 'idle' as const } : x)),
        }));
        return;
      }
    } else if (step.k === 'error') {
      if (!alive()) return;
      set((s) => ({
        sessions: patchTurn(s.sessions, sid, turnId, (t) => {
          t.running = false;
          t.collapsed = false;
          t.durationMs = Date.now() - t.startedAt;
          t.error = { title: step.title, message: step.message, details: step.details };
        }).map((x) => (x.id === sid ? { ...x, status: 'error' as const } : x)),
      }));
      return;
    } else if (step.k === 'final') {
      if (!alive()) return;
      set((s) => ({
        sessions: patchTurn(s.sessions, sid, turnId, (t) => {
          t.running = false;
          t.collapsed = true;
          t.durationMs = Date.now() - t.startedAt;
          t.final = step.text;
          t.followUps = step.followUps;
        }).map((x) => (x.id === sid ? { ...x, status: 'idle' as const } : x)),
      }));
    }
  }
}

/** The text of every earlier message, so the agent keeps the conversation. */
function toHistory(
  messages: Message[],
  compaction?: { text: string; upTo: number },
): ChatMessage[] {
  return historyForModel(messages, compaction, plainHistory);
}

/** Tool summaries are capped per turn and across the whole history. */
/** The expanded tool row keeps this much output; the model still gets 300. */
const TOOL_OUTPUT_CHARS = 8000;
const TURN_TOOL_CHARS = 900;
const HISTORY_TOOL_CHARS = 12_000;

/** `tool target [ok|error]: result`, one line per call, result truncated. */
function turnToolSummary(turn: AssistantTurn): string {
  const lines = turn.blocks
    .flatMap((block) => (block.type === 'group' ? block.group.actions : []))
    .map((action) => {
      const status = action.ok === false ? 'error' : 'ok';
      const result = (action.result ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
      const label = action.sub ? `${action.sub}:${action.label}` : action.label;
      const target = action.value ? ` ${action.value}` : '';
      return `- ${label}${target} [${status}]${result ? `: ${result}` : ''}`;
    })
    .filter(Boolean);
  const text = lines.slice(0, 20).join('\n');
  return text.length > TURN_TOOL_CHARS ? `${text.slice(0, TURN_TOOL_CHARS)}\n…` : text;
}

/**
 * The history the model sees: every user message, and per turn the final
 * answer plus a compact list of what the tools actually did.
 */
function plainHistory(messages: Message[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  let toolBudget = HISTORY_TOOL_CHARS;
  for (const message of messages) {
    if (message.kind === 'user') {
      out.push({ role: 'user', text: message.text });
      continue;
    }
    const parts: string[] = [];
    if (message.turn.final) parts.push(message.turn.final);
    if (toolBudget > 0) {
      const tools = turnToolSummary(message.turn);
      if (tools) {
        parts.push(`Tools used:\n${tools}`);
        toolBudget -= tools.length;
      }
    }
    if (parts.length) out.push({ role: 'assistant', text: parts.join('\n\n') });
  }
  return out;
}

async function runLive(
  sid: string,
  turnId: string,
  text: string,
  mode: Mode,
  model: string,
  token: number,
  set: (fn: (s: AppStore) => Partial<AppStore>) => void,
  get: () => AppStore,
  resume?: AgentSnapshot,
  history?: ChatMessage[],
) {
  const alive = () => token === runToken;
  const controller = new AbortController();
  liveControllers.set(turnId, controller);
  let textBlockId: string | null = null;
  let groupId: string | null = null;

  const pushText = (chunk: string) => {
    if (!alive() || !chunk) return;
    set((s) => ({
      sessions: patchTurn(s.sessions, sid, turnId, (t) => {
        if (!textBlockId) {
          const id = uid();
          textBlockId = id;
          t.blocks.push({ type: 'text', id, text: '' });
        }
        const block = t.blocks.find((b) => b.id === textBlockId);
        if (block && block.type === 'text') block.text += chunk;
      }),
    }));
  };

  const modeMap: Record<string, PermissionMode> = {
    // Canonical ids plus the English labels older profiles stored.
    ask: 'ask',
    risky: 'risky',
    'allow-all': 'allow-all',
    'read-only': 'read-only',
    'Ask every time': 'ask',
    'Ask for risky actions only': 'risky',
    'Allow all in this project': 'allow-all',
    'Read-only': 'read-only',
  };
  const configured = get().settings.permissionMode;
  const permissionMode = modeMap[configured] ?? (configured as PermissionMode) ?? 'risky';

  try {
    await runLiveTurn({
      sessionId: sid,
      projectId: get().projectId,
      text,
      mode,
      model,
      lang: get().lang,
      permissionMode,
      files: get().fileContents,
      instructions: collectInstructions(get().fileContents, get().globalInstructions).text,
      skills: skillPromptList(get().skills),
      mcp: get().mcp,
      allowedRules: rulesFor(sid),
      roleModels: get().settings.roleModels,
      skillBody: (() => {
        const skill = get().skills.find((s) => s.id === get().activeSkill && s.enabled);
        return skill ? { name: skill.name, body: skill.body ?? '' } : undefined;
      })(),
      history,
      resume,
      onAgentState: (state) => {
        if (!alive()) return;
        set((s) => ({
          sessions: patchTurn(s.sessions, sid, turnId, (t) => {
            t.agent = state;
            t.context = state;
          }),
        }));
      },
      onFileWrite: (path, contents) => {
        if (!alive()) return;
        get().writeProjectFile(path, contents);
      },
      signal: controller.signal,
      ask: async (req: AskRequest) => {
        if (!alive()) return 'deny';
        const perm: Permission = {
          id: uid(),
          tool: req.tool,
          action: `${req.tool} ${String(req.args.path ?? req.args.command ?? '')}`.trim(),
          command: typeof req.args.command === 'string' ? req.args.command : undefined,
          path: typeof req.args.path === 'string' ? req.args.path : undefined,
          risk: req.risk,
        };
        set((s) => ({
          sessions: patchTurn(s.sessions, sid, turnId, (t) => {
            t.permission = perm;
          }).map((x) => (x.id === sid ? { ...x, status: 'waiting' as const } : x)),
        }));
        get().pushNotification({
          id: uid(),
          kind: 'permission',
          titleKey: 'notif.permissionTitle',
          bodyKey: 'notif.permissionBody',
          vars: { title: get().sessions.find((x) => x.id === sid)?.title ?? translate(get().lang, 'tab.newChat') },
          at: Date.now(),
          read: false,
          sessionId: sid,
          actionKey: 'notif.review',
        });
        const decision = await new Promise<'allow-once' | 'allow-always' | 'deny'>((resolve) =>
          permissionWaiters.set(perm.id, resolve),
        );
        if (decision === 'allow-always' && canRemember(req.risk)) {
          allowRule(sid, ruleKey(req.tool, req.args));
        }
        return decision === 'deny' ? 'deny' : 'allow';
      },
      onEvent: (event) => {
        if (!alive()) return;
        if (event.type === 'text') {
          // A sub-agent's own narration stays out of the main answer; its
          // findings arrive as the tool result.
          if (!event.sub) pushText(event.text);
        } else if (event.type === 'tool_start') {
          const kind: ToolKind = /write|edit|patch/.test(event.name)
            ? 'edit'
            : /command|shell|preview/.test(event.name)
              ? 'cmd'
              : /git_/.test(event.name)
                ? 'git'
                : /plan|mission/.test(event.name)
                  ? 'think'
                  : 'read';
          const target = String(
            event.args.path ?? event.args.pattern ?? event.args.query ?? event.args.command ?? '',
          ).trim();
          const label = event.sub ? `${event.sub} · ${event.name}` : event.name;
          const sub = event.sub;
          const detail = toolDetail(event.name, event.args);
          const parentId = sub ? groupId : null;
          set((s) => ({
            sessions: patchTurn(s.sessions, sid, turnId, (t) => {
              const parent = parentId ? t.blocks.find((b) => b.id === parentId) : undefined;
              if (parent && parent.type === 'group') {
                parent.group.actions.push({
                  id: `${parent.id}-${parent.group.actions.length}`,
                  kind,
                  label,
                  value: target,
                  status: 'running',
                  sub,
                  tool: event.name,
                  detail,
                });
                return;
              }
              const id = uid();
              groupId = id;
              t.blocks.push({
                type: 'group',
                id,
                group: {
                  id,
                  done: false,
                  actions: [
                  {
                    id: `${id}-0`,
                    kind,
                    label,
                    value: target,
                    status: 'running',
                    sub,
                    tool: event.name,
                    detail,
                  },
                ],
                },
              });
            }),
          }));
        } else if (event.type === 'tool_end') {
          set((s) => ({
            sessions: patchTurn(s.sessions, sid, turnId, (t) => {
              const block = t.blocks.find((b) => b.id === groupId);
              if (block && block.type === 'group') {
                const action =
                  [...block.group.actions].reverse().find((a) => a.status === 'running') ??
                  block.group.actions[block.group.actions.length - 1];
                if (action) {
                  action.status = 'done';
                  action.ok = event.ok;
                  action.result = event.result.slice(0, 300);
                  // The row keeps more than the model summary, up to a cap.
                  action.output = event.result.slice(0, TOOL_OUTPUT_CHARS);
                  action.truncated = event.result.length > TOOL_OUTPUT_CHARS;
                }
                if (!event.sub) block.group.done = true;
              }
            }),
          }));
        } else if (event.type === 'final') {
          set((s) => ({
            sessions: patchTurn(s.sessions, sid, turnId, (t) => {
              const last = t.blocks[t.blocks.length - 1];
              if (last && last.type === 'text') t.blocks = t.blocks.slice(0, -1);
              t.final = event.text;
              t.followUps = [];
            }).map((x) => (x.id === sid ? { ...x, status: 'idle' as const } : x)),
          }));
          textBlockId = null;
        } else if (event.type === 'notice') {
          get().toast(event.text);
        } else if (event.type === 'banner') {
          set((s) => ({
            sessions: patchTurn(s.sessions, sid, turnId, (t) => {
              t.banner = event.text;
            }),
          }));
        }
      },
    });
    if (!alive()) return;
    set((s) => ({
      sessions: patchTurn(s.sessions, sid, turnId, (t) => {
        t.running = false;
        t.collapsed = true;
        t.permission = undefined;
        t.durationMs = Date.now() - t.startedAt;
        t.agent = undefined;
        t.interrupted = false;
      }).map((x) => (x.id === sid ? { ...x, status: 'idle' as const } : x)),
    }));
    get().resolveSessionNotifications(sid);
    get().pushNotification({
      id: uid(),
      kind: 'finished',
      titleKey: 'notif.finishedTitle',
      bodyKey: 'notif.finishedBody',
      vars: { title: get().sessions.find((x) => x.id === sid)?.title ?? translate(get().lang, 'tab.newChat') },
      at: Date.now(),
      read: false,
      sessionId: sid,
      actionKey: 'notif.openChat',
    });
  } catch (err) {
    if (!alive()) return;
    const code = err instanceof ProviderError ? err.code : 'network';
    const message = err instanceof Error ? err.message : String(err);
    const stopped = code === 'aborted';
    const noModel = err instanceof NoWorkingModelError;
    // Did this failed run leave the project different from its checkpoint?
    const current = get();
    const failed = current.sessions.find((s) => s.id === sid);
    const failedTurn = failed
      ? [...failed.messages].reverse().find((m) => m.kind === 'assistant' && m.turn.id === turnId)
      : undefined;
    const checkpointId =
      failedTurn && failedTurn.kind === 'assistant' ? failedTurn.turn.checkpoint?.id : undefined;
    const record = checkpointId ? getCheckpoint(checkpointId) : undefined;
    const changed = record ? diffContents(record.files, current.fileContents).total : 0;
    set((s) => ({
      sessions: patchTurn(s.sessions, sid, turnId, (t) => {
        t.running = false;
        t.collapsed = false;
        t.permission = undefined;
        t.durationMs = Date.now() - t.startedAt;
        t.error = {
          title: stopped
            ? 'Stopped'
            : noModel
              ? translate(get().lang, 'model.noWorking')
              : 'Model error',
          message: noModel
            ? translate(get().lang, 'model.noWorkingHint')
            : message,
          details: noModel ? message : ERROR_HINT[code],
          code: noModel ? 'no-model' : undefined,
        };
        t.recovery = changed && !stopped ? { changed } : undefined;
      }).map((x) => (x.id === sid ? { ...x, status: stopped ? ('idle' as const) : ('error' as const) } : x)),
    }));
    get().resolveSessionNotifications(sid);
    if (!stopped) {
      get().pushNotification({
        id: uid(),
        kind: 'error',
        titleKey: 'notif.errorTitle',
        bodyKey: 'notif.errorBody',
        vars: { title: get().sessions.find((x) => x.id === sid)?.title ?? translate(get().lang, 'tab.newChat') },
        at: Date.now(),
        read: false,
        sessionId: sid,
        actionKey: 'notif.openChat',
      });
    }
  } finally {
    liveControllers.delete(turnId);
    drainQueue(get);
  }
}

export const getLastTurn = lastAssistant;
export const STAGE_ORDER: DiffLine['type'][] = ['ctx', 'add', 'del'];
export const changedFilesCount = (files: ChangedFile[]) => files.length;
