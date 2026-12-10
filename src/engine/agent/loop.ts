import type { ChatMessage, ChatRequest, Delta, ModelResult, ToolSpec } from '../providers/types';
import { decide, type PermissionMode, type Risk, type ToolCategory } from './permissions';

export interface AgentTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  risk: Risk;
  run: (args: Record<string, unknown>, ctx: { signal?: AbortSignal }) => Promise<string>;
}

export type AgentEvent =
  | { type: 'text'; text: string; sub?: string }
  | { type: 'thinking'; text: string; sub?: string }
  | { type: 'tool_start'; name: string; args: Record<string, unknown>; sub?: string }
  | { type: 'tool_end'; name: string; ok: boolean; result: string; sub?: string }
  | { type: 'notice'; text: string; sub?: string }
  | { type: 'banner'; text: string; sub?: string }
  | { type: 'final'; text: string; sub?: string }
  | { type: 'error'; message: string; sub?: string };

export type ModelFn = (
  req: ChatRequest,
  onDelta: (delta: Delta) => void,
) => Promise<ModelResult>;

export interface RunOptions {
  model: ModelFn;
  modelId: string;
  tools: AgentTool[];
  messages: ChatMessage[];
  maxSteps?: number;
  permissionMode: PermissionMode;
  allowedRules?: Set<string>;
  untrusted?: boolean;
  mode?: 'build' | 'plan';
  ask: (req: {
    tool: string;
    args: Record<string, unknown>;
    risk: Risk;
  }) => Promise<'allow' | 'deny'>;
  onEvent?: (event: AgentEvent) => void;
  signal?: AbortSignal;
  /** Results of tool calls that already ran (by call id); they are never re-run. */
  completed?: Record<string, string>;
  /** Called with the full message list after each step and each tool result. */
  onMessages?: (messages: ChatMessage[]) => void;
  onToolDone?: (callId: string, output: string) => void;
  /** Called after a file-writing tool succeeded. */
  onFileWrite?: (path: string) => void;
  /**
   * Runs after the model stops calling tools, but only when this turn wrote
   * files. A non-null result is fed back as a failure to fix.
   */
  verify?: (messages: ChatMessage[]) => Promise<string | null>;
  /** Upper bound on verification rounds per turn (default 2). */
  maxVerifyRounds?: number;
}

export interface RunResult {
  messages: ChatMessage[];
  text: string;
  steps: number;
  stopped: boolean;
}

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Tools that change the project; they make verification worth running. */
const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'multi_edit', 'apply_patch']);
/** Tools that run something outside the file tree. */
const COMMAND_TOOLS = new Set([
  'run_command',
  'shell_status',
  'shell_kill',
  'preview_open',
  'preview_reload',
  'git_stage',
  'git_commit',
  'git_branch',
]);

const categoryOf = (name: string): ToolCategory =>
  WRITE_TOOLS.has(name) ? 'edit' : COMMAND_TOOLS.has(name) ? 'command' : 'other';

export async function runAgent(opts: RunOptions): Promise<RunResult> {
  const emit = (event: AgentEvent) => opts.onEvent?.(event);
  const maxVerifyRounds = opts.maxVerifyRounds ?? 2;
  let filesWritten = 0;
  let verifyRounds = 0;
  const messages: ChatMessage[] = opts.messages.map((m) => ({ ...m }));
  const specs: ToolSpec[] = opts.tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));
  const calls = new Map<string, number>();
  const maxSteps = opts.maxSteps ?? 80;
  let steps = 0;

  for (; steps < maxSteps; steps++) {
    if (opts.signal?.aborted) return { messages, text: '', steps, stopped: true };

    const result = await opts.model(
      {
        model: opts.modelId,
        messages,
        tools: specs,
        signal: opts.signal,
      },
      (delta) => emit(delta),
    );

    messages.push({
      role: 'assistant',
      text: result.text,
      toolCalls: result.toolCalls.length ? result.toolCalls : undefined,
    });
    opts.onMessages?.(messages);

    if (result.endedEarly) emit({ type: 'notice', text: 'The stream ended early.' });

    if (!result.toolCalls.length) {
      if (opts.verify && filesWritten > 0 && verifyRounds < maxVerifyRounds) {
        verifyRounds += 1;
        emit({ type: 'notice', text: 'Verifying the changes…' });
        let problem: string | null = null;
        try {
          problem = await opts.verify(messages);
        } catch {
          // A verifier that cannot run is not a failed change.
          problem = null;
        }
        if (problem) {
          emit({ type: 'notice', text: 'Verification failed — asking the model to fix it.' });
          messages.push({
            role: 'user',
            text: `Verification failed:\n${problem.slice(0, 4000)}\nFix it.`,
          });
          opts.onMessages?.(messages);
          continue;
        }
      }
      emit({ type: 'final', text: result.text });
      return { messages, text: result.text, steps: steps + 1, stopped: false };
    }

    let repeated = false;
    for (const call of result.toolCalls) {
      // A resumed turn must not repeat work that already finished before the
      // reload: its stored result is replayed to the model instead.
      const already = opts.completed?.[call.id];
      if (already !== undefined) {
        messages.push({ role: 'tool', toolCallId: call.id, text: already });
        continue;
      }
      const args = parseArgs(call.arguments);
      const signature = `${call.name}:${JSON.stringify(args)}`;
      const seen = (calls.get(signature) ?? 0) + 1;
      calls.set(signature, seen);

      const tool = opts.tools.find((t) => t.name === call.name);
      if (!tool) {
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          text: `Unknown tool: ${call.name}`,
        });
        continue;
      }

      if (seen >= 3) {
        repeated = true;
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          text: 'This exact call has repeated three times. Stop and explain what is blocking you.',
        });
        continue;
      }

      if (opts.mode === 'plan' && tool.risk !== 'low') {
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          text: 'Plan mode is read-only. Propose the change with plan_propose instead.',
        });
        continue;
      }

      const ruleKey = `${tool.name}:${String(args.path ?? args.command ?? '')}`;
      const decision = decide(opts.permissionMode, tool.risk, {
        hasRule: opts.allowedRules?.has(ruleKey),
        untrustedContent: opts.untrusted,
        category: categoryOf(tool.name),
      });
      if (decision === 'deny') {
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          text: 'Blocked: this action is not allowed in the current permission mode.',
        });
        continue;
      }
      if (decision === 'ask') {
        const answer = await opts.ask({ tool: tool.name, args, risk: tool.risk });
        if (answer === 'deny') {
          messages.push({
            role: 'tool',
            toolCallId: call.id,
            text: 'User denied this action.',
          });
          continue;
        }
      }

      emit({ type: 'tool_start', name: tool.name, args });
      try {
        const output = await tool.run(args, { signal: opts.signal });
        if (WRITE_TOOLS.has(tool.name)) {
          filesWritten += 1;
          if (typeof args.path === 'string') opts.onFileWrite?.(args.path);
        }
        emit({ type: 'tool_end', name: tool.name, ok: true, result: output });
        messages.push({ role: 'tool', toolCallId: call.id, text: output });
        opts.onToolDone?.(call.id, output);
        opts.onMessages?.(messages);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        emit({ type: 'tool_end', name: tool.name, ok: false, result: message });
        messages.push({ role: 'tool', toolCallId: call.id, text: `Error: ${message}` });
        opts.onToolDone?.(call.id, `Error: ${message}`);
        opts.onMessages?.(messages);
        if (opts.signal?.aborted) return { messages, text: '', steps: steps + 1, stopped: true };
      }
    }

    if (repeated) {
      emit({ type: 'notice', text: 'Stopped after a repeated identical tool call.' });
      return { messages, text: '', steps: steps + 1, stopped: true };
    }
  }

  emit({ type: 'notice', text: `Reached the step limit (${maxSteps}).` });
  return { messages, text: '', steps, stopped: true };
}
