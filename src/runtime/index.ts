import { startPreview } from './preview';
import { runningProcess, startProcess, stopAll } from './processes';
import { setRuntime } from './state';
import { bootRuntime, peekRuntime, runtimeSupport } from './webcontainer';
import { mountWorkspace } from './workspace';

export { useRuntime, runtimeSnapshot, resetRuntimeState, reloadPreview, type RuntimeSnapshot } from './state';
export {
  processList,
  runningProcess,
  startProcess,
  killProcess,
  stopAll,
  subscribeProcesses,
  splitCommand,
  type ManagedProcess,
} from './processes';
export { runtimeSupport, peekRuntime, teardownRuntime } from './webcontainer';
export { attachShell } from './terminal';
export { startPreview, stopPreview } from './preview';
export { syncFile, mountWorkspace } from './workspace';
export type { RuntimeSupport } from './webcontainer';

const message = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown runtime error';

/**
 * Boots the WebContainer (once) and mounts the given project files into it.
 * Cross-origin isolation is re-checked first so the caller gets a clear error.
 */
export async function ensureRuntime(files: Record<string, string>): Promise<void> {
  if (runtimeSupport() !== 'full') {
    setRuntime({
      phase: 'unsupported',
      error: 'This page is not cross-origin isolated, so the sandboxed runtime cannot boot.',
    });
    throw new Error('The sandboxed runtime needs cross-origin isolation.');
  }
  if (peekRuntime()) return;
  setRuntime({ phase: 'booting', error: null });
  try {
    await bootRuntime();
    const count = await mountWorkspace(files);
    setRuntime({ phase: 'ready', files: count, error: null });
  } catch (error) {
    setRuntime({ phase: 'error', error: message(error) });
    throw error;
  }
}

/** Convenience for the preview button: runtime + mounted files + server. */
export async function startPreviewWithRuntime(files: Record<string, string>): Promise<string> {
  await ensureRuntime(files);
  return startPreview();
}

export interface ProjectRunResult {
  ready: boolean;
  command: string;
  port?: number;
  url?: string;
  logs: string[];
}

/** The command a project declares, or a plain static server when it has none. */
export function projectCommand(files: Record<string, string>): { command: string; argv: string[]; label: string } | null {
  let scripts: Record<string, string> = {};
  const raw = files['package.json'];
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { scripts?: Record<string, string>; main?: string };
      scripts = parsed.scripts ?? {};
    } catch {
      // an invalid package.json falls through to the file checks below
    }
  }
  if (scripts.dev) return { command: 'npm', argv: ['run', 'dev'], label: 'npm run dev' };
  if (scripts.start) return { command: 'npm', argv: ['start'], label: 'npm start' };
  if (scripts.serve) return { command: 'npm', argv: ['run', 'serve'], label: 'npm run serve' };
  const entry = ['server.js', 'app.js', 'index.js', 'main.js'].find((name) => files[name]);
  if (entry) return { command: 'node', argv: [entry], label: `node ${entry}` };
  return null;
}

/**
 * Runs the project the way its own package.json says, in the background. A
 * project without a script starts the built-in static preview instead.
 */
export async function startProjectServer(
  files: Record<string, string>,
): Promise<ProjectRunResult> {
  await ensureRuntime(files);
  const spec = projectCommand(files);
  if (!spec) {
    const url = await startPreview();
    return { ready: true, command: 'static preview', url, port: 5173, logs: [] };
  }
  // One dev server at a time: the previous one is stopped first.
  await stopAll();
  const { process, ready } = await startProcess(spec.command, spec.argv, { label: spec.label });
  return {
    ready,
    command: spec.label,
    port: process.port,
    url: process.url,
    logs: process.logs,
  };
}

/** Opens the preview tab on the running server, starting one when needed. */
export async function openPreviewForProject(files: Record<string, string>): Promise<string> {
  await ensureRuntime(files);
  const running = runningProcess();
  if (running?.url) {
    setRuntime({ previewPhase: 'running', previewUrl: running.url, previewError: null });
    return running.url;
  }
  return startPreview();
}
