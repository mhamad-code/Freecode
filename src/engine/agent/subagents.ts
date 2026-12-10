import { runAgent, type AgentEvent, type AgentTool, type ModelFn } from './loop';
import type { PermissionMode } from './permissions';
import type { ChatMessage } from '../providers/types';

/**
 * Read-only sub-agents. They run the same loop with a filtered tool list, so a
 * sub-agent can never edit files, spawn another agent, or leak its messages
 * into the parent's resume snapshot.
 */

export type SubAgentRole = 'finder' | 'planner' | 'reviewer';

export interface SubAgentTask {
  role: SubAgentRole;
  task: string;
}

interface RoleSpec {
  tools: string[];
  maxSteps: number;
  prompt: string;
}

export const SUBAGENT_ROLES: Record<SubAgentRole, RoleSpec> = {
  finder: {
    tools: ['list_files', 'grep', 'read_file', 'find_symbol'],
    maxSteps: 12,
    prompt:
      'You are the finder. Locate the files relevant to the task. Use read-only tools only. ' +
      'Return a short list of `path — one-line reason`, most relevant first. Never edit anything.',
  },
  planner: {
    tools: ['list_files', 'grep', 'read_file', 'find_symbol'],
    maxSteps: 15,
    prompt:
      'You are the planner. Read the code, then return a numbered plan: the files to change, ' +
      'the exact change per file, the risks, and how to verify the result. Use read-only tools only.',
  },
  reviewer: {
    tools: ['list_files', 'grep', 'read_file', 'find_symbol', 'git_diff'],
    maxSteps: 15,
    prompt:
      'You are the reviewer. Inspect the changes and report concrete bugs, missed requirements and ' +
      'risks with path and line. Say "no issues" only if that is true. Use read-only tools only.',
  },
};

export const isSubAgentRole = (value: unknown): value is SubAgentRole =>
  value === 'finder' || value === 'planner' || value === 'reviewer';

export interface SubAgentDeps {
  model: ModelFn;
  modelId: string;
  permissionMode: PermissionMode;
  ask: (req: {
    tool: string;
    args: Record<string, unknown>;
    risk: 'low' | 'medium' | 'high';
  }) => Promise<'allow' | 'deny'>;
  allowedRules?: Set<string>;
  signal?: AbortSignal;
  onEvent?: (event: AgentEvent) => void;
  /** Role → model override (Phase 7). Falls back to the parent model. */
  models?: Partial<Record<SubAgentRole, string>>;
  maxOutputChars?: number;
}

const SPAWN_TOOLS = new Set(['spawn_agent', 'spawn_agents']);

/** Runs one read-only sub-agent and returns only its final text. */
export async function runSubagent(
  task: SubAgentTask,
  deps: SubAgentDeps,
  allTools: AgentTool[],
): Promise<string> {
  const role = SUBAGENT_ROLES[task.role];
  if (!role) return `Unknown role: ${String(task.role)}`;
  const tools = allTools.filter(
    (tool) => role.tools.includes(tool.name) && !SPAWN_TOOLS.has(tool.name),
  );
  const messages: ChatMessage[] = [
    {
      role: 'system',
      text: `${role.prompt}\n\nThis sub-agent is read-only: tools ${role.tools.join(', ')}.`,
    },
    { role: 'user', text: task.task },
  ];
  const forward = (event: AgentEvent) => deps.onEvent?.({ ...event, sub: task.role });
  const result = await runAgent({
    model: deps.model,
    modelId: deps.models?.[task.role] ?? deps.modelId,
    messages,
    tools,
    maxSteps: role.maxSteps,
    permissionMode: 'read-only',
    allowedRules: deps.allowedRules,
    ask: deps.ask,
    signal: deps.signal,
    onEvent: forward,
  });
  const text = (result.text || '').trim() || '(no findings)';
  const cap = deps.maxOutputChars ?? 4000;
  return text.length > cap ? `${text.slice(0, cap)}\n… truncated` : text;
}

function parseTasks(args: Record<string, unknown>): SubAgentTask[] {
  const raw =
    typeof args.tasks === 'string'
      ? (() => {
          try {
            return JSON.parse(args.tasks);
          } catch {
            return null;
          }
        })()
      : args.tasks;
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((item) => {
      const entry = item as { role?: unknown; task?: unknown };
      return {
        role: isSubAgentRole(entry?.role) ? entry.role : ('finder' as SubAgentRole),
        task: typeof entry?.task === 'string' ? entry.task : '',
      };
    })
    .filter((task) => task.task.trim().length > 0);
}

const MAX_PARALLEL = 4;

/**
 * The two tools the main agent gets. Both are risk: low because they only
 * read, and they never receive the spawn tools themselves.
 */
export function makeSubagentTools(deps: SubAgentDeps, allTools: AgentTool[]): AgentTool[] {
  const tools: AgentTool[] = [
    {
      name: 'spawn_agent',
      description:
        'Run one read-only sub-agent (finder, planner or reviewer) and get its findings. Use finder before editing a large task and reviewer after.',
      parameters: {
        type: 'object',
        properties: {
          role: { type: 'string', enum: ['finder', 'planner', 'reviewer'] },
          task: { type: 'string' },
        },
        required: ['role', 'task'],
      },
      risk: 'low',
      run: async (args, ctx) => {
        const role = isSubAgentRole(args.role) ? args.role : 'finder';
        const task = String(args.task ?? '').trim();
        if (!task) throw new Error('A task is required.');
        return runSubagent({ role, task }, { ...deps, signal: ctx.signal ?? deps.signal }, allTools);
      },
    },
    {
      name: 'spawn_agents',
      description: 'Run up to four read-only sub-agents in parallel and return each result.',
      parameters: {
        type: 'object',
        properties: {
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                role: { type: 'string', enum: ['finder', 'planner', 'reviewer'] },
                task: { type: 'string' },
              },
              required: ['role', 'task'],
            },
          },
        },
        required: ['tasks'],
      },
      risk: 'low',
      run: async (args, ctx) => {
        const tasks = parseTasks(args);
        if (!tasks.length) throw new Error('At least one { role, task } is required.');
        const batch = tasks.slice(0, MAX_PARALLEL);
        const results = await Promise.all(
          batch.map((task) =>
            runSubagent(task, { ...deps, signal: ctx.signal ?? deps.signal }, allTools),
          ),
        );
        return batch.map((task, i) => `## ${task.role}\n${results[i]}`).join('\n\n');
      },
    },
  ];
  return tools;
}
