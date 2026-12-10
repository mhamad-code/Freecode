import type { ToolDetail } from './types';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Pulls the interesting text out of a tool call's arguments. */
export function toolDetail(name: string, args: Record<string, unknown>): ToolDetail {
  const path = text(args.path);
  switch (name) {
    case 'write_file':
      return { path, content: text(args.content) };
    case 'edit_file':
      return { path, before: text(args.old_str), after: text(args.new_str) };
    case 'multi_edit': {
      // Some models send `edits` as a JSON string instead of an array.
      let raw: unknown = args.edits;
      if (typeof raw === 'string') {
        try {
          raw = JSON.parse(raw);
        } catch {
          raw = [];
        }
      }
      const edits = Array.isArray(raw) ? raw : [];
      const pairs = edits.map((entry) => (entry && typeof entry === 'object' ? entry : {}));
      return {
        path,
        before: pairs.map((pair) => text((pair as Record<string, unknown>).old_str)).join('\n'),
        after: pairs.map((pair) => text((pair as Record<string, unknown>).new_str)).join('\n'),
      };
    }
    case 'apply_patch':
      return { path, content: text(args.patch) };
    case 'read_file':
    case 'list_files':
      return { path };
    case 'grep':
      return { pattern: text(args.pattern) };
    case 'find_symbol':
      return { query: text(args.query) };
    case 'run_command':
      return { command: text(args.command) };
    case 'use_skill':
      return { query: text(args.name) };
    case 'git_stage':
      return { path };
    case 'git_commit':
      return { command: text(args.message) };
    case 'git_branch':
      return { command: text(args.name) };
    default:
      return { path, command: text(args.command), query: text(args.query) };
  }
}

export type ToolIconKind =
  | 'read'
  | 'edit'
  | 'search'
  | 'list'
  | 'run'
  | 'preview'
  | 'git'
  | 'plan'
  | 'skill'
  | 'generic';

/** The icon family for a tool row. */
export function toolIcon(name: string): ToolIconKind {
  switch (name) {
    case 'read_file':
      return 'read';
    case 'write_file':
    case 'edit_file':
    case 'multi_edit':
    case 'apply_patch':
      return 'edit';
    case 'grep':
    case 'find_symbol':
      return 'search';
    case 'list_files':
      return 'list';
    case 'run_command':
    case 'shell_status':
    case 'shell_kill':
      return 'run';
    case 'preview_open':
    case 'preview_reload':
      return 'preview';
    case 'git_status':
    case 'git_diff':
    case 'git_stage':
    case 'git_commit':
    case 'git_branch':
      return 'git';
    case 'plan_propose':
    case 'mission_update':
      return 'plan';
    case 'use_skill':
      return 'skill';
    default:
      return 'generic';
  }
}

const TARGET_KEYS: Record<string, string> = {
  read_file: 'tool.read',
  list_files: 'tool.list',
  grep: 'tool.search',
  find_symbol: 'tool.find',
  write_file: 'tool.wrote',
  edit_file: 'tool.edited',
  multi_edit: 'tool.edited',
  apply_patch: 'tool.patched',
  run_command: 'tool.ran',
  shell_status: 'tool.shellStatus',
  shell_kill: 'tool.shellKill',
  preview_open: 'tool.previewStarted',
  preview_reload: 'tool.previewReloaded',
  plan_propose: 'tool.plan',
  mission_update: 'tool.mission',
  use_skill: 'tool.skill',
};

/** The i18n key and its target for a readable action row. */
export function toolLabel(name: string, detail: ToolDetail): { key: string; target: string } {
  // Demo/story actions already carry a human label ("Read", "Edited").
  if (!/^[a-z][a-z0-9_]*$/.test(name)) return { key: 'tool.raw', target: name };
  if (name.startsWith('git_')) {
    return { key: 'tool.git', target: name.slice(4).replace(/_/g, ' ') };
  }
  const key = TARGET_KEYS[name] ?? 'tool.unknown';
  const target =
    detail.path || detail.command || detail.pattern || detail.query || name.replace(/_/g, ' ');
  return { key, target: target || name.replace(/_/g, ' ') };
}

/** Text shown when a row is expanded: the full body for writes, else output. */
export function rowBody(action: {
  tool?: string;
  detail?: ToolDetail;
  output?: string;
  result?: string;
}): string {
  return action.output ?? action.result ?? '';
}
