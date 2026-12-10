import { buildSystemPrompt } from '../engine/agent/prompt';
import { runAgent, type AgentEvent, type AgentTool, type ModelFn } from '../engine/agent/loop';
import type { PermissionMode, Risk } from '../engine/agent/permissions';
import { makeSubagentTools, type SubAgentRole } from '../engine/agent/subagents';
import { WriteGuard } from '../engine/agent/tools/edit';
import {
  editFileTool,
  listFilesTool,
  multiEditTool,
  readFileTool,
  writeFileTool,
} from '../engine/agent/tools/fs';
import { applyPatchTool } from '../engine/agent/tools/patch';
import { grepFiles } from '../engine/agent/tools/search';
import { ProviderError } from '../engine/providers/errors';
import {
  LITE_MAX_TOKENS,
  LITE_SYSTEM_PROMPT,
  liteReducedRetry,
  shouldUseLite,
  toLiteRequest,
} from '../engine/providers/lite';
import type { ChatMessage, Delta } from '../engine/providers/types';
import { peekRuntime, runtimeSupport } from '../runtime/webcontainer';
import { mountWorkspace, reloadPreview, runtimeSnapshot } from '../runtime';
import { killProcess, processList, splitCommand, startProcess } from '../runtime/processes';
import type { AgentSnapshot, Message } from './types';
import { decode } from '../storage/projectFs';
import { mountProjectFiles, projectFsFor, readProjectFile } from './projectBridge';
import { registryFor, loadProviders, saveProviders, secretFor } from './providersStore';
import { buildCatalog, findModel, flattenCatalog, pickDefaultModel } from './modelCatalog';
import { NoWorkingModelError, recordHealth, resolveWorkingModel } from './modelProbe';
import { translate, type Lang } from './i18n';
import { recordRequest } from './requestCounter';
import { recordUsage } from './usageLog';
import { getLiteSetting } from './liteMode';
import { unifiedPatch } from './diff';
import { headContents } from './localGit';
import { mcpAgentTools } from './mcp';
import { recordProviderRequest } from './providerLog';
import { buildIndex, findSymbols, getIndex, setIndex } from './projectIndex';
import type { McpServer } from './types';

export interface AskRequest {
  tool: string;
  args: Record<string, unknown>;
  risk: Risk;
}

export interface LiveTurnOptions {
  sessionId: string;
  /** The project that owns the files; the project FS is keyed by this id. */
  projectId?: string;
  text: string;
  mode: 'build' | 'plan' | 'mission' | 'skills';
  lang: Lang;
  permissionMode: PermissionMode;
  /** Selected composer model. Falls back to the catalog default when absent. */
  model?: string;
  onEvent: (event: AgentEvent) => void;
  ask: (req: AskRequest) => Promise<'allow' | 'deny'>;
  /** The project's files as the editor has them; mounted before the turn. */
  files?: Record<string, string>;
  /** Called after a write/edit tool lands, so the store can show it at once. */
  onFileWrite?: (path: string, contents: string) => void;
  /** Project instructions: AGENTS.md, .freecode/rules.md and global ones. */
  instructions?: string;
  /** Enabled skills, advertised so the model knows when to load one. */
  skills?: { name: string; description: string }[];
  /** Remote MCP servers whose tools join this turn (already policy-filtered). */
  mcp?: McpServer[];
  /** The skill the user selected in Skills mode (its body is mandatory). */
  skillBody?: { name: string; body: string };
  /** Earlier user/assistant text, so the agent keeps the conversation. */
  history?: ChatMessage[];
  /** Persisted state of an interrupted turn; continues instead of restarting. */
  resume?: AgentSnapshot;
  /** Mirrors the running agent state into the store, for a reload/resume. */
  onAgentState?: (state: AgentSnapshot) => void;
  /** Session "allow always" rules, keyed `tool:path-or-command`. */
  allowedRules?: Set<string>;
  /** Per-role model overrides for the read-only sub-agents. */
  roleModels?: Partial<Record<SubAgentRole, string>>;
  /** Run the automatic verification loop after files are written (default on). */
  verify?: boolean;
  signal?: AbortSignal;
}



export interface LiveProviderChoice {
  providerId: string;
  modelId: string;
}

/** Resolves the provider that serves `preferred`, or the catalog default. */
export function liveProviderChoice(preferred?: string): LiveProviderChoice | null {
  const providers = loadProviders();
  if (preferred) {
    const hit = findModel(providers, preferred);
    if (hit && hit.provider.corsStatus !== 'blocked') {
      return { providerId: hit.provider.id, modelId: hit.model.id };
    }
  }
  const models = flattenCatalog(buildCatalog(providers, false));
  const fallback = pickDefaultModel(models);
  return fallback ? { providerId: fallback.providerId, modelId: fallback.id } : null;
}

export async function hasLiveProvider(preferred?: string): Promise<boolean> {
  const choice = liveProviderChoice(preferred);
  if (!choice) return false;
  const provider = loadProviders().find((p) => p.id === choice.providerId);
  if (!provider) return false;
  if (provider.auth.type === 'none') return true;
  const key = provider.keys[0];
  return key ? Boolean(await secretFor(provider.id, key.id)) : false;
}

export async function runLiveTurn(opts: LiveTurnOptions): Promise<{ text: string }> {
  // The default and any selected model must pass a real request first.
  const resolved = await resolveWorkingModel(opts.model);
  if (!resolved.choice) throw new NoWorkingModelError(resolved.skipped);
  const choice = resolved.choice;
  if (resolved.skipped.length) {
    opts.onEvent({
      type: 'notice',
      text: translate(opts.lang, 'model.switched', {
        skipped: resolved.skipped.map((s) => s.modelId).join(', '),
        model: choice.modelId,
      }),
    });
  }
  const registry = registryFor(loadProviders());
  const provider = loadProviders().find((p) => p.id === choice.providerId);
  const known = provider?.models.find((m) => m.id === choice.modelId);
  const lite = provider ? shouldUseLite(getLiteSetting(), provider) : false;
  let replyOnly = lite || known?.health === 'no-tools';
  if (lite) {
    opts.onEvent({ type: 'banner', text: translate(opts.lang, 'lite.banner') });
  } else if (replyOnly) {
    opts.onEvent({ type: 'banner', text: translate(opts.lang, 'model.replyOnly') });
  }
  const fs = await projectFsFor(opts.projectId ?? opts.sessionId);
  await mountProjectFiles(fs, opts.files ?? {});
  const guard = new WriteGuard();
  const io = { fs, guard };

  /** Mirrors a file the agent just changed into the editor's store. */
  const publish = async (path: string) => {
    const contents = await readProjectFile(fs, path);
    if (contents !== undefined) opts.onFileWrite?.(path, contents);
  };

  const readAll = async () => {
    const files: Record<string, string> = {};
    for (const file of await fs.walk()) files[file.path] = decode(await fs.read(file.path));
    return files;
  };

  const CHECK_SCRIPTS = ['typecheck', 'build', 'test'] as const;
  const CHECK_TIMEOUT_MS = 120_000;

  /** Runs the project's own check script in the container; a non-zero exit is the problem. */
  const runProjectCheck = async (files: Record<string, string>): Promise<string | null> => {
    const raw = files['package.json'];
    if (!raw) return null;
    let scripts: Record<string, unknown> = {};
    try {
      scripts = (JSON.parse(raw) as { scripts?: Record<string, unknown> }).scripts ?? {};
    } catch {
      return 'package.json is not valid JSON.';
    }
    const script = CHECK_SCRIPTS.find((name) => typeof scripts[name] === 'string');
    if (!script) return null;
    if (runtimeSupport() !== 'full') return null;
    const container = peekRuntime();
    if (!container) return null;
    await mountWorkspace(files);
    const child = await container.spawn('npm', ['run', script]);
    const chunks: string[] = [];
    let size = 0;
    const pump = (async () => {
      const reader = child.output.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        if (size < 40_000) {
          chunks.push(value);
          size += value.length;
        }
      }
    })().catch(() => undefined);
    const timeout = new Promise<'timeout'>((resolve) =>
      setTimeout(() => resolve('timeout'), CHECK_TIMEOUT_MS),
    );
    const exit = await Promise.race([child.exit, timeout]);
    await pump;
    const body = chunks.join('').replace(/\s+$/, '');
    const tail = body.length > 2000 ? `…${body.slice(-2000)}` : body;
    if (exit === 'timeout') {
      void child.kill();
      return `npm run ${script} did not finish within ${CHECK_TIMEOUT_MS / 1000}s.${tail ? `\n${tail}` : ''}`;
    }
    if (exit === 0) return null;
    return `npm run ${script} exited with code ${exit}.${tail ? `\n${tail}` : ''}`;
  };

  /** Console errors the preview page reported about itself. */
  const previewProblems = async (): Promise<string | null> => {
    const snapshot = runtimeSnapshot();
    if (snapshot.previewPhase !== 'running' || !snapshot.previewUrl) return null;
    reloadPreview();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      const base = snapshot.previewUrl.replace(/\/$/, '');
      const res = await fetch(`${base}/__errors`, { cache: 'no-store' });
      if (!res.ok) return null;
      const errors = (await res.json()) as { message?: string }[];
      const messages = [...new Set(errors.map((error) => String(error.message ?? '')).filter(Boolean))].slice(-5);
      if (!messages.length) return null;
      return `The preview reported errors:\n${messages.map((entry) => `- ${entry}`).join('\n')}`;
    } catch {
      return null;
    }
  };

  const verify = async (): Promise<string | null> => {
    if (opts.verify === false) return null;
    const files = await readAll();
    const fromRuntime = await runProjectCheck(files);
    if (fromRuntime) return fromRuntime;
    return previewProblems();
  };

const RUNNABLE = new Set(['node', 'npm', 'npx']);

  const tools: AgentTool[] = [
    {
      name: 'read_file',
      description: 'Read a text file from the project. Returns line-numbered text.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } },
        required: ['path'],
      },
      risk: 'low',
      run: async (args) => {
        const result = await readFileTool(
          io,
          String(args.path ?? ''),
          typeof args.offset === 'number' ? args.offset : 1,
          typeof args.limit === 'number' ? args.limit : 2000,
        );
        return result.text;
      },
    },
    {
      name: 'list_files',
      description: 'List files and directories under a path.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, depth: { type: 'number' } },
      },
      risk: 'low',
      run: async (args) =>
        JSON.stringify(
          await listFilesTool(
            io,
            String(args.path ?? ''),
            typeof args.depth === 'number' ? args.depth : 2,
          ),
        ),
    },
    {
      name: 'grep',
      description: 'Search file contents with a regular expression.',
      parameters: {
        type: 'object',
        properties: { pattern: { type: 'string' }, glob: { type: 'string' } },
        required: ['pattern'],
      },
      risk: 'low',
      run: async (args) =>
        JSON.stringify(
          grepFiles(await readAll(), String(args.pattern ?? ''), {
            glob: typeof args.glob === 'string' ? args.glob : undefined,
          }),
        ),
    },
    {
      name: 'find_symbol',
      description:
        'Find files that declare a symbol (function, class, const, interface, type) using the project index.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
      },
      risk: 'low',
      run: async (args) => {
        const query = String(args.query ?? '').trim();
        if (!query) throw new Error('A symbol name is required.');
        const indexKey = opts.projectId ?? opts.sessionId;
        const index = getIndex(indexKey) ?? buildIndex(await readAll());
        setIndex(indexKey, index);
        const hits = findSymbols(index, query);
        return hits.length ? JSON.stringify(hits) : `No symbol matches "${query}".`;
      },
    },
    {
      name: 'write_file',
      description: 'Create or overwrite a file. Read an existing file before overwriting it.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
      risk: 'medium',
      run: async (args) => {
        const result = await writeFileTool(io, String(args.path ?? ''), String(args.content ?? ''));
        await publish(result.path);
        return `Wrote ${result.path}`;
      },
    },
    {
      name: 'edit_file',
      description: 'Replace a unique string in a file.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, old_str: { type: 'string' }, new_str: { type: 'string' } },
        required: ['path', 'old_str', 'new_str'],
      },
      risk: 'medium',
      run: async (args) => {
        const result = await editFileTool(
          io,
          String(args.path ?? ''),
          String(args.old_str ?? ''),
          String(args.new_str ?? ''),
        );
        await publish(result.path);
        return `Edited ${result.path} (${result.matches} match${result.matches === 1 ? '' : 'es'})`;
      },
    },
    {
      name: 'multi_edit',
      description:
        'Apply several exact-string edits to one file, in order. If any edit fails, nothing is written and the failing edit is reported.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          edits: {
            type: 'array',
            items: {
              type: 'object',
              properties: { old_str: { type: 'string' }, new_str: { type: 'string' } },
              required: ['old_str', 'new_str'],
            },
          },
        },
        required: ['path', 'edits'],
      },
      risk: 'medium',
      run: async (args) => {
        const raw = typeof args.edits === 'string' ? JSON.parse(args.edits) : args.edits;
        const edits = (Array.isArray(raw) ? raw : []).map((edit) => {
          const entry = edit as { old_str?: unknown; new_str?: unknown };
          return { old_str: String(entry?.old_str ?? ''), new_str: String(entry?.new_str ?? '') };
        });
        const result = await multiEditTool(io, String(args.path ?? ''), edits);
        await publish(result.path);
        return `Edited ${result.path} (${result.applied} edits)`;
      },
    },
    {
      name: 'apply_patch',
      description:
        'Apply a unified diff (git style) to one or more files. Every hunk is validated against the real content first; if anything does not match, nothing is written.',
      parameters: {
        type: 'object',
        properties: { patch: { type: 'string' } },
        required: ['patch'],
      },
      risk: 'medium',
      run: async (args) => {
        const result = await applyPatchTool(io, String(args.patch ?? ''));
        for (const path of result.files) await publish(path);
        return result.summary;
      },
    },
    {
      name: 'use_skill',
      description: `Load the full instructions of an enabled skill before following it. Skills: ${(opts.skills ?? []).map((s) => s.name).join(', ') || 'none enabled'}.`,
      parameters: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
      risk: 'low',
      run: async (args) => {
        const { useStore } = await import('../store');
        const { skillByName } = await import('./skills');
        const state = useStore.getState();
        const name = String(args.name ?? '').trim();
        const skill = skillByName(state.skills, name);
        if (!skill || !skill.enabled) {
          throw new Error(
            `No enabled skill named "${name}". Enabled: ${state.skills.filter((s) => s.enabled).map((s) => s.name).join(', ') || 'none'}.`,
          );
        }
        state.markSkillUsed(skill.id);
        return skill.body ?? skill.description;
      },
    },
    {
      name: 'plan_propose',
      description:
        'Record the plan for this turn in the Plan panel instead of editing files. Use it in Plan mode.',
      parameters: {
        type: 'object',
        properties: { plan: { type: 'string' } },
        required: ['plan'],
      },
      risk: 'low',
      run: async (args) => {
        const plan = String(args.plan ?? '').trim();
        if (!plan) throw new Error('A plan is required.');
        const { useStore } = await import('../store');
        useStore.getState().setAgentPlan(plan);
        return 'Plan recorded.';
      },
    },
    {
      name: 'mission_update',
      description:
        'Record the mission status (and optional progress) so the user can follow an autonomous run.',
      parameters: {
        type: 'object',
        properties: { status: { type: 'string' }, progress: { type: 'string' } },
        required: ['status'],
      },
      risk: 'low',
      run: async (args) => {
        const status = String(args.status ?? '').trim();
        if (!status) throw new Error('A status is required.');
        const progress = typeof args.progress === 'string' ? args.progress.trim() : undefined;
        const { useStore } = await import('../store');
        useStore.getState().setMissionState({ status, progress });
        return 'Mission updated.';
      },
    },
    {
      name: 'run_command',
      description:
        'Run a command in the browser runtime. Only node, npm and npx are available; no shell pipes or &&. Set background: true for a dev server: it keeps running, returns its port and first output after server-ready or 5 seconds, and its logs stay readable with shell_status.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string' },
          background: { type: 'boolean' },
        },
        required: ['command'],
      },
      risk: 'medium',
      run: async (args, ctx) => {
        const container = peekRuntime();
        if (!container) {
          throw new Error(
            'The runtime is not running. Open the terminal to start it, then try again.',
          );
        }
        const argv = splitCommand(String(args.command ?? ''));
        if (!argv.length) throw new Error('A command is required.');
        if (!RUNNABLE.has(argv[0])) {
          throw new Error(`Only node, npm and npx can run here (got ${argv[0]}).`);
        }
        if (args.background === true) {
          const started = await startProcess(argv[0], argv.slice(1), {
            label: argv.join(' '),
            readyTimeoutMs: 5000,
          });
          const logs = started.process.logs.slice(-40).join('\n');
          const where = started.process.url
            ? `Listening on ${started.process.url} (port ${started.process.port}). Open it with preview_open.`
            : started.process.status === 'exited'
              ? `The process exited with code ${started.process.exitCode ?? '?'}. Read the output and fix it.`
              : 'Still starting: no port announced yet. Check again with shell_status before claiming it works.';
          return `Running in the background as ${started.process.id} (${started.process.status}). ${where}${logs ? `\n${logs}` : ''}`;
        }
        const child = await container.spawn(argv[0], argv.slice(1));
        const chunks: string[] = [];
        let size = 0;
        let truncated = false;
        const reader = child.output.getReader();
        const pump = (async () => {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) return;
            if (size < 20_000) {
              chunks.push(value);
              size += value.length;
            } else {
              truncated = true;
            }
          }
        })().catch(() => undefined);
        const kill = () => void child.kill();
        ctx.signal?.addEventListener('abort', kill, { once: true });
        const exit = await child.exit;
        ctx.signal?.removeEventListener('abort', kill);
        await pump;
        if (ctx.signal?.aborted) throw new Error('The command was stopped.');
        const body = chunks.join('').trim();
        return `exit ${exit}${truncated ? ' (output truncated)' : ''}${body ? `\n${body}` : ''}`;
      },
    },
    {
      name: 'shell_status',
      description:
        'List the processes this session started (with port, state and the last lines of output) so you can check a server before claiming it works.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' } },
      },
      risk: 'low',
      run: async (args) => {
        const id = typeof args.id === 'string' ? args.id : '';
        const list = processList().filter((p) => !id || p.id === id);
        if (!list.length) return 'No process is running in this session.';
        return JSON.stringify(
          list.map((p) => ({
            id: p.id,
            command: p.command,
            status: p.status,
            port: p.port,
            url: p.url,
            exitCode: p.exitCode,
            output: p.logs.slice(-30).join('\n'),
          })),
        );
      },
    },
    {
      name: 'shell_kill',
      description: 'Stop a background process started with run_command background: true.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' } },
      },
      risk: 'medium',
      run: async (args) => {
        const id = typeof args.id === 'string' ? args.id : undefined;
        const stopped = await killProcess(id);
        if (!stopped) return 'No running process to stop.';
        const tail = stopped.logs.slice(-6).join('\n');
        return `Stopped ${stopped.id} (${stopped.command}).${tail ? `\n${tail}` : ''}`;
      },
    },
    {
      name: 'preview_open',
      description:
        'Open the live preview tab for the project, starting the running dev server URL or the built-in static server. Call it after starting or changing a project.',
      parameters: { type: 'object', properties: {} },
      risk: 'low',
      run: async () => {
        const files = await readAll();
        const runtime = await import('../runtime');
        await runtime.ensureRuntime(files);
        await mountWorkspace(files);
        const url = await runtime.openPreviewForProject(files);
        const { useStore } = await import('../store');
        useStore.getState().openTool('preview');
        return `Preview opened at ${url} in the preview tab.`;
      },
    },
    {
      name: 'preview_reload',
      description: 'Reload the preview iframe after a change.',
      parameters: { type: 'object', properties: {} },
      risk: 'low',
      run: async () => {
        reloadPreview();
        return 'Preview reloaded.';
      },
    },
    {
      name: 'git_status',
      description: 'Show the local git branch, HEAD commit and every changed file.',
      parameters: { type: 'object', properties: {} },
      risk: 'low',
      run: async () => {
        const { useStore } = await import('../store');
        const state = useStore.getState();
        return JSON.stringify({
          branch: state.git.branch,
          head: state.gitRepo.head,
          branches: Object.keys(state.gitRepo.branches),
          staged: state.git.files.filter((file) => file.staged).map((file) => file.path),
          changes: state.git.files.map((file) => ({ path: file.path, status: file.status, staged: file.staged })),
        });
      },
    },
    {
      name: 'git_diff',
      description: 'Unified diff of the working files against the last local commit.',
      parameters: { type: 'object', properties: { path: { type: 'string' } } },
      risk: 'low',
      run: async (args) => {
        const { useStore } = await import('../store');
        const state = useStore.getState();
        const head = headContents(state.gitRepo);
        const path = typeof args.path === 'string' ? args.path : '';
        if (path) {
          return unifiedPatch(path, head[path] ?? '', state.fileContents[path] ?? '') || `No changes in ${path}.`;
        }
        const paths = [...new Set([...Object.keys(head), ...Object.keys(state.fileContents)])].filter(
          (entry) => !entry.startsWith('.freecode/'),
        );
        const parts = paths
          .map((entry) => unifiedPatch(entry, head[entry] ?? '', state.fileContents[entry] ?? ''))
          .filter(Boolean);
        return parts.length ? parts.join('\n') : 'The working tree is clean.';
      },
    },
    {
      name: 'git_stage',
      description: 'Stage one file, or every change, for the next local commit.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, all: { type: 'boolean' } },
      },
      risk: 'medium',
      run: async (args) => {
        const { useStore } = await import('../store');
        const state = useStore.getState();
        if (args.all === true) {
          state.stageAll(true);
          return 'Staged every change.';
        }
        const path = String(args.path ?? '');
        if (!path) throw new Error('Pass a path or all: true');
        if (!state.git.files.some((file) => file.path === path)) throw new Error(`No changes for ${path}`);
        state.stageFile(path);
        return `Staged ${path}.`;
      },
    },
    {
      name: 'git_commit',
      description: 'Commit the staged changes locally and return the real commit SHA.',
      parameters: {
        type: 'object',
        properties: { message: { type: 'string' } },
        required: ['message'],
      },
      risk: 'medium',
      run: async (args) => {
        const { useStore } = await import('../store');
        const state = useStore.getState();
        if (!state.git.files.some((file) => file.staged)) {
          throw new Error('Nothing is staged: call git_stage first.');
        }
        const sha = await state.commitLocal(String(args.message ?? ''));
        if (!sha) throw new Error('The commit was not created.');
        const next = useStore.getState();
        return `Committed ${sha.slice(0, 7)} on ${next.git.branch} (${next.git.commits.length} local commits).`;
      },
    },
    {
      name: 'git_branch',
      description: 'List, create or switch local branches.',
      parameters: {
        type: 'object',
        properties: { action: { type: 'string' }, name: { type: 'string' } },
      },
      risk: 'medium',
      run: async (args) => {
        const { useStore } = await import('../store');
        const state = useStore.getState();
        const action = String(args.action ?? 'list');
        const name = String(args.name ?? '').trim();
        if (action === 'create') {
          if (!name) throw new Error('A branch name is required.');
          state.createBranch(name);
          return `Created ${name}.`;
        }
        if (action === 'switch') {
          if (!name) throw new Error('A branch name is required.');
          state.checkout(name);
          return `On ${useStore.getState().git.branch}.`;
        }
        return JSON.stringify({ branch: state.git.branch, branches: Object.keys(state.gitRepo.branches) });
      },
    },
    // Remote MCP tools: `ask` and `block` policies never reach this list as
    // silent actions; blocked tools are dropped in mcpAgentTools.
    ...mcpAgentTools(opts.mcp ?? []),
  ];

  /**
   * Sub-agents keep the parent's provider and model shape, minus the light-mode
   * reshaping: they are read-only and only ever run inside a real tool turn.
   */
  const subModel: ModelFn = async (req, onDelta) => {
    recordRequest(choice.providerId);
    return registry.chat(choice.providerId, { ...req, model: req.model || choice.modelId }, onDelta);
  };
  tools.push(
    ...makeSubagentTools(
      {
        model: subModel,
        modelId: choice.modelId,
        permissionMode: 'read-only',
        ask: opts.ask,
        signal: opts.signal,
        onEvent: opts.onEvent,
        allowedRules: opts.allowedRules,
        models: opts.roleModels,
      },
      tools,
    ),
  );

  const runtimeFull = runtimeSupport() === 'full';
  const system = lite
    ? LITE_SYSTEM_PROMPT
    : buildSystemPrompt({
        projectRoot: runtimeFull ? 'project' : '/',
        runtime: runtimeFull ? 'full' : 'limited',
        permissionMode: opts.permissionMode,
        mode: opts.mode,
        locale: opts.lang,
        instructions: opts.instructions,
        skills: opts.skills,
        skillBody: opts.skillBody,
      });
  const baseMessages: ChatMessage[] = opts.resume
    ? opts.resume.messages.map((message) => ({ ...message }))
    : [
        { role: 'system', text: system },
        ...(opts.history ?? []),
        { role: 'user', text: opts.text },
      ];
  const completed: Record<string, string> = { ...(opts.resume?.completed ?? {}) };
  const systemChars = opts.resume ? (opts.resume.systemChars ?? 0) : system.length;
  const instructionChars = (opts.instructions ?? '').length;
  const toolChars = lite
    ? 0
    : JSON.stringify(
        tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters,
        })),
      ).length;
  let latest: ChatMessage[] = baseMessages;
  let lastUsage: { inTok: number; outTok: number } | undefined;
  const publishState = () =>
    opts.onAgentState?.({
      messages: latest.map((message) => ({ ...message })),
      completed: { ...completed },
      lastUsage,
      systemChars,
      toolChars,
      instructionChars,
    });
  publishState();
  const messages: ChatMessage[] = lite
    ? toLiteRequest({ model: choice.modelId, messages: baseMessages }).messages
    : baseMessages;

  const result = await runAgent({
    modelId: choice.modelId,
    messages,
    tools,
    completed,
    onMessages: (next) => {
      latest = next.map((message) => ({ ...message }));
      publishState();
    },
    onToolDone: (callId, output) => {
      completed[callId] = output;
      publishState();
    },
    permissionMode: opts.permissionMode,
    allowedRules: opts.allowedRules,
    mode: opts.mode === 'plan' ? 'plan' : 'build',
    signal: opts.signal,
    ask: opts.ask,
    onEvent: opts.onEvent,
    verify: opts.verify === false ? undefined : verify,
    model: async (req, onDelta: (delta: Delta) => void) => {
      recordRequest(choice.providerId);
      const shaped = lite
        ? toLiteRequest({ ...req, model: choice.modelId, maxTokens: req.maxTokens ?? LITE_MAX_TOKENS })
        : { ...req, model: choice.modelId };
      const request = replyOnly
        ? { ...shaped, tools: undefined, toolChoice: undefined }
        : shaped;
      let emitted = false;
      const emit = (delta: Delta) => {
        emitted = true;
        onDelta(delta);
      };
      /** Every real request is logged for the Usage screen. */
      const chatLogged = async (next: typeof request) => {
        const started = Date.now();
        try {
          const result = await registry.chat(choice.providerId, next, emit);
          if (result.usage) {
            lastUsage = { inTok: result.usage.inTok, outTok: result.usage.outTok };
            publishState();
          }
          recordUsage({
            provider: choice.providerId,
            model: choice.modelId,
            input: result.usage?.inTok ?? 0,
            output: result.usage?.outTok ?? 0,
            cached: result.usage?.cacheTok ?? 0,
          });
          void recordProviderRequest({
            provider: choice.providerId,
            model: choice.modelId,
            outcome: 'ok',
            latencyMs: Date.now() - started,
            inputTokens: result.usage?.inTok,
            outputTokens: result.usage?.outTok,
          });
          return result;
        } catch (err) {
          void recordProviderRequest({
            provider: choice.providerId,
            model: choice.modelId,
            outcome: 'error',
            status: err instanceof ProviderError ? err.status : undefined,
            code: err instanceof ProviderError ? err.code : 'network',
            latencyMs: Date.now() - started,
          });
          throw err;
        }
      };
      try {
        return await chatLogged(request);
      } catch (err) {
        const reduced = lite ? liteReducedRetry(shaped, err, emitted) : null;
        if (reduced) {
          // A free tier can reserve the requested output budget against a small
          // allowance; ask for less instead of failing the turn.
          opts.onEvent({ type: 'banner', text: translate(opts.lang, 'lite.reduced') });
          return chatLogged(reduced);
        }
        if (replyOnly || !(err instanceof ProviderError) || err.code !== 'unsupported-tools') {
          throw err;
        }
        // The model answered, it just cannot call tools: retry as plain chat.
        replyOnly = true;
        saveProviders(
          recordHealth(loadProviders(), choice.providerId, choice.modelId, {
            status: 'no-tools',
            error: err.providerMessage ?? err.message,
          }),
        );
        opts.onEvent({ type: 'banner', text: translate(opts.lang, 'model.replyOnly') });
        return chatLogged({
          ...req,
          model: choice.modelId,
          tools: undefined,
          toolChoice: undefined,
        });
      }
    },
  });

  return { text: result.text };
}

/**
 * A model-written compaction summary, requested only once the context passes
 * the threshold. Any failure returns null so the deterministic summary is kept.
 */
export async function summarizeConversation(opts: {
  messages: Message[];
  lang: Lang;
  model?: string;
}): Promise<string | null> {
  try {
    const resolved = await resolveWorkingModel(opts.model);
    if (!resolved.choice) return null;
    const choice = resolved.choice;
    const transcript = opts.messages
      .map((message) =>
        message.kind === 'user'
          ? `User: ${message.text}`
          : `Assistant: ${message.turn.final || '(no final answer)'}`,
      )
      .join('\n\n')
      .slice(-24_000);
    if (!transcript.trim()) return null;
    const registry = registryFor(loadProviders());
    const result = await registry.chat(choice.providerId, {
      model: choice.modelId,
      messages: [
        {
          role: 'system',
          text:
            'Compress this coding conversation into a compact working summary for the same agent: ' +
            'the goal, the decisions, the files changed, the commands and their outcomes, and any ' +
            'open problem. Plain text, no headings, at most 40 lines. Never invent anything.',
        },
        { role: 'user', text: transcript },
      ],
      maxTokens: 1200,
      temperature: 0.2,
    });
    const text = result.text.trim();
    return text || null;
  } catch {
    return null;
  }
}
