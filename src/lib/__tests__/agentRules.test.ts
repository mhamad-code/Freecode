import { beforeEach, describe, expect, it } from 'vitest';
import {
  allowRule,
  canRemember,
  clearRules,
  hasRule,
  ruleFromPermission,
  ruleKey,
  rulesFor,
} from '../agentRules';

describe('agent allow-always rules', () => {
  beforeEach(() => clearRules());

  it('keys a rule by tool and target', () => {
    expect(ruleKey('edit_file', { path: 'src/a.ts' })).toBe('edit_file:src/a.ts');
    expect(ruleKey('run_command', { command: 'npm run build' })).toBe('run_command:npm run build');
  });

  it('builds the same key from a permission prompt', () => {
    expect(ruleFromPermission({ tool: 'edit_file', path: 'src/a.ts' })).toBe('edit_file:src/a.ts');
    expect(ruleFromPermission({ path: 'src/a.ts' })).toBeUndefined();
  });

  it('remembers a rule per session only', () => {
    allowRule('s1', 'edit_file:src/a.ts');
    expect(hasRule('s1', 'edit_file:src/a.ts')).toBe(true);
    expect(hasRule('s2', 'edit_file:src/a.ts')).toBe(false);
    expect([...rulesFor('s1')]).toEqual(['edit_file:src/a.ts']);
  });

  it('never remembers a high-risk action', () => {
    expect(canRemember('medium')).toBe(true);
    expect(canRemember('high')).toBe(false);
  });
});
