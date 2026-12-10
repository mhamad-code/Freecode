import type { ChatMessage } from '../engine/providers/types';

export type ToolKind = 'think' | 'cmd' | 'read' | 'edit' | 'browser' | 'mcp' | 'skill' | 'git';
export type Mode = 'build' | 'plan' | 'mission' | 'skills';
export type Effort = 'low' | 'medium' | 'high';

/** What a tool call received, kept so the chat can show the real content. */
export interface ToolDetail {
  path?: string;
  pattern?: string;
  query?: string;
  command?: string;
  /** write_file content or apply_patch text. */
  content?: string;
  /** edit_file / multi_edit: the replaced text and its replacement. */
  before?: string;
  after?: string;
}

export interface Action {
  id: string;
  kind: ToolKind;
  label: string;
  value: string;
  status: 'running' | 'done';
  /** Set when the tool finished: false means it threw. */
  ok?: boolean;
  /** The tool's result, truncated to 300 characters (for the model history). */
  result?: string;
  /** The sub-agent that ran this tool, so the UI can nest it. */
  sub?: string;
  /** Real tool name, so the row can say "Read src/App.tsx". */
  tool?: string;
  /** The call's own text (file body, edit strings, patch, command). */
  detail?: ToolDetail;
  /** The full output kept for the expanded row, capped when stored. */
  output?: string;
  /** True when `output` was cut. */
  truncated?: boolean;
}

export interface Group {
  id: string;
  actions: Action[];
  done: boolean;
}

export type Block =
  | { type: 'text'; id: string; text: string }
  | { type: 'group'; id: string; group: Group };

export type Permission = {
  id: string;
  /** The tool name, kept so "allow always" can build its rule key. */
  tool?: string;
  action: string;
  command?: string;
  path?: string;
  risk: 'low' | 'medium' | 'high';
  decision?: 'allow-once' | 'allow-always' | 'deny';
};

/**
 * Everything needed to continue a live turn after a reload: the exact model
 * messages so far and the result of every tool call that already finished, so
 * a resume can never run a finished tool twice.
 */
export interface AgentSnapshot {
  messages: ChatMessage[];
  completed: Record<string, string>;
  /** Provider-reported usage of the last request, when the provider sent it. */
  lastUsage?: { inTok: number; outTok: number };
  /** Characters of the real system prompt, tool schemas and instructions. */
  systemChars?: number;
  toolChars?: number;
  instructionChars?: number;
}

export interface AssistantTurn {
  id: string;
  blocks: Block[];
  final: string;
  followUps: string[];
  running: boolean;
  startedAt: number;
  durationMs?: number;
  stopped?: boolean;
  error?: { title: string; message: string; details: string; code?: 'no-model' };
  /** Persistent notice for this turn, e.g. a model that cannot use tools. */
  banner?: string;
  permission?: Permission;
  collapsed: boolean;
  checkpoint?: { id: string; label: string; files: number };
  /** Set when a failed turn left the project different from its checkpoint. */
  recovery?: { changed: number };
  /** Persisted agent state for a turn that a reload interrupted. */
  agent?: AgentSnapshot;
  /** The last real context the model saw, kept for the context window panel. */
  context?: AgentSnapshot;
  /** True when the tab was closed mid-turn and the state above can continue. */
  interrupted?: boolean;
}

export type UserMessage = { id: string; role: 'user'; kind: 'user'; text: string; at: number };
export type AssistantMessage = { id: string; role: 'assistant'; kind: 'assistant'; turn: AssistantTurn };
export type Message = UserMessage | AssistantMessage;

export interface Session {
  id: string;
  title: string;
  project: string;
  messages: Message[];
  status: 'idle' | 'running' | 'waiting' | 'error';
  mode: Mode;
  draft: string;
  /** Messages typed while a turn is running, sent one per finished turn. */
  queued: string[];
  model: string;
  effort: Effort;
  updatedAt: number;
  /** Shown first in the drawer and the Chats page. */
  pinned?: boolean;
  /** Hidden from the drawer; still listed under the Archived filter. */
  archived?: boolean;
  /**
   * A local summary used only for the model's context. UI messages are never
   * deleted, and the summary is ignored as soon as the conversation changes.
   */
  compaction?: { text: string; upTo: number; at: number };
}

export type ToolTabKind =
  | 'launcher'
  | 'files'
  | 'browser'
  | 'terminal'
  | 'overview'
  | 'changes'
  | 'plan'
  | 'editor'
  | 'preview';

export interface ToolTab {
  id: string;
  kind: ToolTabKind;
  title: string;
  path?: string;
}

export interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'dir';
  children?: FileNode[];
  status?: 'M' | 'A' | 'D' | 'U' | null;
  active?: boolean;
}

export interface DiffLine {
  type: 'add' | 'del' | 'ctx';
  text: string;
  oldNo?: number;
  newNo?: number;
  strong?: [number, number][];
}

export interface Hunk {
  id: string;
  header: string;
  lines: DiffLine[];
  state: 'pending' | 'accepted' | 'rejected';
}

export interface ChangedFile {
  path: string;
  status: 'M' | 'A' | 'D' | 'R' | 'U';
  additions: number;
  deletions: number;
  staged: boolean;
  agent?: boolean;
  active?: boolean;
  hunks: Hunk[];
}

export interface Commit {
  hash: string;
  message: string;
  author: string;
  at: number;
}

export interface Branch {
  name: string;
  current?: boolean;
  ahead?: number;
  behind?: number;
}

export interface GitState {
  branch: string;
  ahead: number;
  behind: number;
  files: ChangedFile[];
  commits: Commit[];
  branches: Branch[];
}

export interface IntegrationAccount {
  id: string;
  name: string;
  connectedAt: string;
  status: 'ok' | 'reauth' | 'error';
}

export interface Integration {
  id: string;
  name: string;
  category: 'connected' | 'popular';
  monogram: string;
  color: string;
  accounts: IntegrationAccount[];
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  scope: 'global' | 'project';
  used: number;
  /** The full SKILL.md body, loaded by the agent through use_skill. */
  body?: string;
  source?: 'builtin' | 'user' | 'github';
  license?: string;
  installedAt?: number;
}

export interface McpTool {
  name: string;
  enabled: boolean;
  description?: string;
  inputSchema?: Record<string, unknown>;
  readOnly?: boolean;
  /** Overrides the server policy for this tool. */
  policy?: 'ask' | 'allow' | 'block';
}

export interface McpServer {
  id: string;
  name: string;
  transport: 'stdio' | 'HTTP' | 'SSE';
  status: 'connected' | 'connecting' | 'error' | 'disabled';
  tools: McpTool[];
  /** Display value: the URL for HTTP/SSE, the command for a skipped stdio entry. */
  command: string;
  url?: string;
  /** Header name for the token; the value is session-only, never stored here. */
  headerName?: string;
  policy: 'ask' | 'auto' | 'block';
  latencyMs?: number;
  lastError?: string;
  lastTestedAt?: number;
  protocolVersion?: string;
}

export interface HeatCell {
  date: string;
  minutes: number;
}

export interface UsageReport {
  messages: number;
  tokens: string;
  input: string;
  output: string;
  cached: string;
  bars: number[];
  streak: { current: number; longest: number; active: number };
  heat: HeatCell[];
}

export interface SiteTemplate {
  id: string;
  name: string;
  description: string;
  kind: string;
  featured?: boolean;
  gradient: string;
  art: 'game' | 'terminal' | 'dashboard' | 'store' | 'portfolio' | 'docs';
}

export interface ToastItem {
  id: string;
  text: string;
  action?: string;
  onAction?: () => void;
}
