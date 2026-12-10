/**
 * Eval runner: 20 fixed small tasks against an OpenAI-compatible endpoint.
 *
 *   npx vite-node evals/run.ts --fake          # starts scripts/fake-openai.mjs (CI)
 *   EVAL_BASE_URL=http://127.0.0.1:11434/v1 OPENAI_API_KEY=... \
 *     EVAL_MODEL=llama3 npx vite-node evals/run.ts
 *
 * It runs the real agent loop (`src/engine/agent/loop.ts`) with the real file
 * tools over an in-memory project, so a task exercises the same tool path the
 * browser uses. Prints pass rate, steps, tokens (when the endpoint reports
 * usage) and time.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runAgent, type ModelFn } from '../src/engine/agent/loop';
import { WriteGuard } from '../src/engine/agent/tools/edit';
import { editFileTool, listFilesTool, readFileTool, writeFileTool } from '../src/engine/agent/tools/fs';
import type { ChatMessage, ModelResult, ToolCall } from '../src/engine/providers/types';
import type { ProjectFS } from '../src/storage/projectFs';

interface Task {
  id: string;
  prompt: string;
  files: Record<string, string>;
  expect?: Record<string, { equals?: string; contains?: string; matches?: string }>;
  absent?: string[];
}

interface TaskJson {
  tasks: Task[];
}

const args = process.argv.slice(2);
const flag = (name: string) => args.some((arg) => arg === `--${name}`);
const option = (name: string) => {
  const hit = args.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};

const FAKE_PORT = 3210;
const baseUrl = (
  option('base') ??
  process.env.EVAL_BASE_URL ??
  `http://127.0.0.1:${FAKE_PORT}/v1`
).replace(/\/$/, '');
const apiKey = process.env.OPENAI_API_KEY ?? 'test';
const modelId = option('model') ?? process.env.EVAL_MODEL ?? 'fake-1';
const only = option('task');
const perTaskMs = Number(process.env.EVAL_TIMEOUT_MS ?? 120_000);

function memoryFs(initial: Record<string, string>): ProjectFS {
  const files = new Map<string, Uint8Array>(
    Object.entries(initial).map(([path, text]) => [path, new TextEncoder().encode(text)]),
  );
  const stat = (path: string) => {
    const bytes = files.get(path);
    return bytes ? { path, type: 'file' as const, size: bytes.length, mtime: 0 } : undefined;
  };
  return {
    list: async (dir) =>
      [...files.keys()]
        .filter((path) => path.startsWith(dir) && !path.slice(dir.length).includes('/'))
        .map((path) => stat(path)!),
    read: async (path) => {
      const found = files.get(path);
      if (!found) throw new Error(`ENOENT: ${path}`);
      return found;
    },
    write: async (path, data) => {
      files.set(path, typeof data === 'string' ? new TextEncoder().encode(data) : data);
    },
    remove: async (path) => {
      files.delete(path);
    },
    mkdir: async () => undefined,
    stat: async (path) => stat(path),
    walk: async () => [...files.keys()].map((path) => stat(path)!),
    snapshot: async () => Object.fromEntries([...files.keys()].map((path) => [path, 'hash'])),
    usage: async () => ({ bytes: 0, files: files.size }),
  };
}

const textOf = async (fs: ProjectFS, path: string) => {
  const stat = await fs.stat(path);
  if (!stat) return undefined;
  return new TextDecoder().decode(await fs.read(path));
};

/** OpenAI wire format for the messages the loop keeps. */
function toOpenAI(messages: ChatMessage[]) {
  return messages.map((message) => {
    if (message.role === 'tool') {
      return { role: 'tool', tool_call_id: message.toolCallId, content: message.text ?? '' };
    }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return {
        role: 'assistant',
        content: message.text ?? '',
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        })),
      };
    }
    return { role: message.role, content: message.text ?? '' };
  });
}

interface Parsed {
  text: string;
  toolCalls: ToolCall[];
  usage: { inTok: number; outTok: number };
}

/** Accepts both a plain JSON reply and an SSE stream. */
function parseReply(body: string): Parsed {
  const parts: unknown[] = [];
  const trimmed = body.trim();
  if (trimmed.startsWith('{')) {
    parts.push(JSON.parse(trimmed));
  } else {
    for (const line of trimmed.split('\n')) {
      const entry = line.trim();
      if (!entry.startsWith('data:')) continue;
      const data = entry.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        parts.push(JSON.parse(data));
      } catch {
        // a keep-alive or comment line
      }
    }
  }
  const text: string[] = [];
  const calls = new Map<number, ToolCall>();
  const usage = { inTok: 0, outTok: 0 };
  for (const part of parts as {
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    choices?: {
      message?: { content?: string; tool_calls?: { id: string; function: { name: string; arguments: string } }[] };
      delta?: {
        content?: string;
        tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
      };
    }[];
  }[]) {
    if (part.usage) {
      usage.inTok += part.usage.prompt_tokens ?? 0;
      usage.outTok += part.usage.completion_tokens ?? 0;
    }
    const choice = part.choices?.[0];
    if (!choice) continue;
    if (typeof choice.message?.content === 'string') text.push(choice.message.content);
    (choice.message?.tool_calls ?? []).forEach((call, index) => {
      calls.set(index, { id: call.id, name: call.function.name, arguments: call.function.arguments });
    });
    if (typeof choice.delta?.content === 'string') text.push(choice.delta.content);
    for (const call of choice.delta?.tool_calls ?? []) {
      const index = call.index ?? 0;
      const previous = calls.get(index) ?? { id: '', name: '', arguments: '' };
      calls.set(index, {
        id: call.id ?? previous.id,
        name: call.function?.name ?? previous.name,
        arguments: previous.arguments + (call.function?.arguments ?? ''),
      });
    }
  }
  return {
    text: text.join(''),
    toolCalls: [...calls.values()].filter((call) => call.name),
    usage,
  };
}

const tokens = { inTok: 0, outTok: 0 };

const model: ModelFn = async (req) => {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: req.model || modelId,
      messages: toOpenAI(req.messages),
      tools: req.tools?.map((tool) => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      })),
      tool_choice: req.tools?.length ? 'auto' : undefined,
      stream: true,
      max_tokens: req.maxTokens ?? 2000,
    }),
    signal: req.signal,
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${body.slice(0, 300)}`);
  const parsed = parseReply(body);
  tokens.inTok += parsed.usage.inTok;
  tokens.outTok += parsed.usage.outTok;
  const result: ModelResult = {
    text: parsed.text,
    thinking: '',
    toolCalls: parsed.toolCalls,
    usage: parsed.usage,
  };
  return result;
};

function fails(task: Task, files: Record<string, string>): string[] {
  const problems: string[] = [];
  for (const [path, check] of Object.entries(task.expect ?? {})) {
    const actual = files[path];
    if (actual === undefined) {
      problems.push(`${path} missing`);
      continue;
    }
    if (check.equals !== undefined && actual !== check.equals) problems.push(`${path} differs`);
    if (check.contains !== undefined && !actual.includes(check.contains)) {
      problems.push(`${path} does not contain ${JSON.stringify(check.contains)}`);
    }
    if (check.matches !== undefined && !new RegExp(check.matches).test(actual)) {
      problems.push(`${path} does not match /${check.matches}/`);
    }
  }
  for (const path of task.absent ?? []) {
    if (files[path] !== undefined) problems.push(`${path} should not exist`);
  }
  return problems;
}

async function runTask(task: Task): Promise<{ id: string; ok: boolean; steps: number; ms: number; problems: string[] }> {
  const fs = memoryFs(task.files);
  const guard = new WriteGuard();
  const io = { fs, guard };
  const started = Date.now();
  let steps = 0;
  try {
    const tools = [
      {
        name: 'read_file',
        description: 'Read a text file. Returns line-numbered text.',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } },
          required: ['path'],
        },
        risk: 'low' as const,
        run: async (toolArgs: Record<string, unknown>) =>
          (await readFileTool(io, String(toolArgs.path ?? ''), 1, 400)).text,
      },
      {
        name: 'list_files',
        description: 'List files under a path.',
        parameters: { type: 'object', properties: { path: { type: 'string' } } },
        risk: 'low' as const,
        run: async (toolArgs: Record<string, unknown>) =>
          JSON.stringify(await listFilesTool(io, String(toolArgs.path ?? ''), 3)),
      },
      {
        name: 'write_file',
        description: 'Create or overwrite a file.',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string' }, content: { type: 'string' } },
          required: ['path', 'content'],
        },
        risk: 'medium' as const,
        run: async (toolArgs: Record<string, unknown>) => {
          const written = await writeFileTool(io, String(toolArgs.path ?? ''), String(toolArgs.content ?? ''));
          return `Wrote ${written.path}`;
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
        risk: 'medium' as const,
        run: async (toolArgs: Record<string, unknown>) => {
          const edited = await editFileTool(
            io,
            String(toolArgs.path ?? ''),
            String(toolArgs.old_str ?? ''),
            String(toolArgs.new_str ?? ''),
          );
          return `Edited ${edited.path}`;
        },
      },
    ];
    const result = await runAgent({
      model,
      modelId: modelId,
      tools,
      messages: [
        {
          role: 'system',
          text:
            'You are a coding agent in a small sandbox project. Use the tools to change files. ' +
            'Read a file before editing it. Keep the change minimal and stop when the task is done.',
        },
        { role: 'user', text: task.prompt },
      ],
      maxSteps: 12,
      permissionMode: 'allow-all',
      ask: async () => 'allow',
      signal: AbortSignal.timeout(perTaskMs),
    });
    steps = result.steps;
  } catch (err) {
    return {
      id: task.id,
      ok: false,
      steps,
      ms: Date.now() - started,
      problems: [err instanceof Error ? err.message : String(err)],
    };
  }
  const files: Record<string, string> = {};
  for (const entry of await fs.walk()) files[entry.path] = (await textOf(fs, entry.path)) ?? '';
  const problems = fails(task, files);
  return { id: task.id, ok: problems.length === 0, steps, ms: Date.now() - started, problems };
}

async function waitFor(url: string, attempts = 60): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${url} did not answer`);
}

async function main() {
  let fake: ReturnType<typeof spawn> | undefined;
  if (flag('fake')) {
    fake = spawn(process.execPath, ['scripts/fake-openai.mjs', String(FAKE_PORT)], { stdio: 'ignore' });
    await waitFor(`http://127.0.0.1:${FAKE_PORT}/__log`);
  }
  const file = fileURLToPath(new URL('./tasks.json', import.meta.url));
  const { tasks } = JSON.parse(readFileSync(file, 'utf8')) as TaskJson;
  const selected = only ? tasks.filter((task) => task.id === only) : tasks;
  const started = Date.now();
  const results = [];
  try {
    for (const task of selected) {
      const result = await runTask(task);
      results.push(result);
      const mark = result.ok ? 'PASS' : 'FAIL';
      console.log(
        `${mark} ${result.id} · ${result.steps} steps · ${result.ms} ms${
          result.problems.length ? ` · ${result.problems.join('; ')}` : ''
        }`,
      );
    }
  } finally {
    fake?.kill();
  }
  const passed = results.filter((result) => result.ok).length;
  const steps = results.reduce((sum, result) => sum + result.steps, 0);
  console.log(
    `\n${passed}/${results.length} passed (${Math.round((passed / Math.max(1, results.length)) * 100)}%) · ` +
      `${steps} steps · ${tokens.inTok + tokens.outTok} tokens` +
      `${tokens.inTok ? ` (${tokens.inTok} in / ${tokens.outTok} out)` : ' (endpoint reported none)'} · ` +
      `${Date.now() - started} ms`,
  );
  if (passed !== results.length) process.exitCode = 1;
}

await main();
