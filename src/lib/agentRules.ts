import type { Risk } from '../engine/agent/permissions';

/**
 * "Allow always" rules, kept per chat session for as long as the tab lives.
 * A rule is `tool:path-or-command`, the same key `runAgent` checks before it
 * asks again.
 */
export function ruleKey(tool: string, args: Record<string, unknown> = {}): string {
  const target = args.path ?? args.command ?? args.pattern ?? '';
  return `${tool}:${String(target)}`;
}

export function ruleFromPermission(permission: {
  tool?: string;
  path?: string;
  command?: string;
}): string | undefined {
  if (!permission.tool) return undefined;
  return ruleKey(permission.tool, {
    path: permission.path,
    command: permission.command,
  });
}

/** High-risk actions are never remembered, whatever the user picked. */
export function canRemember(risk: Risk): boolean {
  return risk !== 'high';
}

const sessionRules = new Map<string, Set<string>>();

export function rulesFor(sessionId: string): Set<string> {
  let rules = sessionRules.get(sessionId);
  if (!rules) {
    rules = new Set<string>();
    sessionRules.set(sessionId, rules);
  }
  return rules;
}

export function allowRule(sessionId: string, key: string): void {
  rulesFor(sessionId).add(key);
}

export function hasRule(sessionId: string, key: string): boolean {
  return sessionRules.get(sessionId)?.has(key) ?? false;
}

export function clearRules(sessionId?: string): void {
  if (sessionId) sessionRules.delete(sessionId);
  else sessionRules.clear();
}
