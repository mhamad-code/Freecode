import type { WebContainerProcess } from '@webcontainer/api';
import { setRuntime } from './state';
import { peekRuntime } from './webcontainer';

/**
 * Processes the agent (or the Run button) started in the WebContainer.
 *
 * A dev server never exits on its own, so its output is buffered here and read
 * with `shell_status`; the process itself is tracked so it can be stopped and
 * so its port can open the preview.
 */
export type ProcessStatus = 'starting' | 'running' | 'exited' | 'killed';

export interface ManagedProcess {
  id: string;
  command: string;
  startedAt: number;
  status: ProcessStatus;
  port?: number;
  url?: string;
  exitCode?: number;
  logs: string[];
}

const LOG_LIMIT = 200;
const processes: ManagedProcess[] = [];
const handles = new Map<string, WebContainerProcess>();
const listeners = new Set<() => void>();
let counter = 0;

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeProcesses(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function processList(): ManagedProcess[] {
  return processes.map((p) => ({ ...p, logs: [...p.logs] }));
}

export function runningProcess(): ManagedProcess | undefined {
  return [...processes].reverse().find((p) => p.status === 'running' || p.status === 'starting');
}

function append(record: ManagedProcess, chunk: string): void {
  const lines = chunk.split('\n');
  for (const line of lines) {
    if (!line && record.logs.length) continue;
    record.logs.push(line);
  }
  if (record.logs.length > LOG_LIMIT) record.logs.splice(0, record.logs.length - LOG_LIMIT);
  emit();
}

function reset(): void {
  processes.length = 0;
  handles.clear();
  emit();
}

/** Splits a command line into an argv, honouring simple quotes. */
export function splitCommand(input: string): string[] {
  const out: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const char of input.trim()) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (/\s/.test(char)) {
      if (current) out.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current) out.push(current);
  return out;
}

export interface StartResult {
  process: ManagedProcess;
  /** True when the container announced a listening port before the timeout. */
  ready: boolean;
}

/**
 * Starts a command in the background. Resolves on the container's
 * `server-ready` event or after `readyTimeoutMs`, whichever comes first, and
 * always includes the first output so a failure can be read and fixed.
 */
export async function startProcess(
  command: string,
  argv: string[],
  options: { readyTimeoutMs?: number; timeoutMs?: number; label?: string } = {},
): Promise<StartResult> {
  const container = peekRuntime();
  if (!container) throw new Error('The runtime is not booted. Open the terminal once, then try again.');
  const id = `p${++counter}`;
  const record: ManagedProcess = {
    id,
    command: options.label ?? [command, ...argv].join(' '),
    startedAt: Date.now(),
    status: 'starting',
    logs: [],
  };
  processes.push(record);
  emit();
  setRuntime({ serverPhase: 'starting', serverCommand: record.command, serverError: null });

  const ready = new Promise<{ port: number; url: string } | null>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      off();
      resolve(null);
    }, options.readyTimeoutMs ?? 5000);
    const off = container.on('server-ready', (port, url) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      off();
      resolve({ port, url });
    });
  });

  let child: WebContainerProcess;
  try {
    child = await container.spawn(command, argv);
  } catch (err) {
    record.status = 'exited';
    record.logs.push(err instanceof Error ? err.message : String(err));
    setRuntime({ serverPhase: 'error', serverError: record.logs.join('\n') });
    emit();
    return { process: { ...record, logs: [...record.logs] }, ready: false };
  }
  handles.set(id, child);
  void (async () => {
    const reader = child.output.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) append(record, value);
      }
    } catch {
      // the stream closes when the process is killed
    }
  })();

  const landed = await ready;
  if (landed) {
    record.status = 'running';
    record.port = landed.port;
    record.url = landed.url;
    setRuntime({
      serverPhase: 'running',
      serverPort: landed.port,
      serverUrl: landed.url,
      serverError: null,
    });
  } else {
    record.status = record.logs.length ? 'running' : 'starting';
    setRuntime({ serverPhase: record.status === 'running' ? 'running' : 'starting' });
  }
  emit();

  void child.exit.then((code) => {
    if (record.status === 'killed') return;
    record.status = 'exited';
    record.exitCode = code;
    handles.delete(id);
    setRuntime({
      serverPhase: code === 0 ? 'idle' : 'error',
      serverError: code === 0 ? null : `exit ${code}\n${record.logs.slice(-12).join('\n')}`,
    });
    append(record, `\nexit ${code}`);
  });

  // A hard timeout stops a command that hangs without listening on a port.
  if (options.timeoutMs) {
    setTimeout(() => {
      if (record.status === 'running' || record.status === 'starting') void killProcess(id);
    }, options.timeoutMs);
  }

  return { process: { ...record, logs: [...record.logs] }, ready: Boolean(landed) };
}

export async function killProcess(id?: string): Promise<ManagedProcess | null> {
  const target = id ? processes.find((p) => p.id === id) : runningProcess();
  if (!target) return null;
  target.status = 'killed';
  const child = handles.get(target.id);
  try {
    child?.kill();
  } catch {
    // already gone
  }
  handles.delete(target.id);
  setRuntime({ serverPhase: 'idle', serverPort: undefined, serverUrl: null, serverError: null });
  emit();
  return { ...target, logs: [...target.logs] };
}

/** Kills everything the agent or the Run button started. */
export async function stopAll(): Promise<void> {
  for (const process of [...processes]) {
    if (process.status === 'running' || process.status === 'starting') await killProcess(process.id);
  }
}

export function resetProcesses(): void {
  reset();
}
