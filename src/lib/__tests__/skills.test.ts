import { describe, expect, it } from 'vitest';
import { builtinSkills } from '../builtinSkills';
import {
  fetchSkillFromUrl,
  parseSkillMd,
  skillFromParsed,
  skillUrlToRaw,
  toSkillMd,
  validateSkillName,
} from '../skills';

const doc = `---
name: test-skill
description: Does one useful thing
license: MIT
---

# Test skill

1. Read the file.
2. Change one line.
`;

describe('SKILL.md', () => {
  it('parses the front matter and the body', () => {
    const parsed = parseSkillMd(doc);
    expect(parsed.name).toBe('test-skill');
    expect(parsed.description).toBe('Does one useful thing');
    expect(parsed.license).toBe('MIT');
    expect(parsed.body).toBe('# Test skill\n\n1. Read the file.\n2. Change one line.');
  });

  it('round-trips through serialization', () => {
    const parsed = parseSkillMd(doc);
    const again = parseSkillMd(toSkillMd({ ...parsed }));
    expect(again).toEqual(parsed);
  });

  it('rejects a document without front matter', () => {
    expect(() => parseSkillMd('# Just markdown')).toThrow(/front matter/);
  });

  it('rejects a missing name, a bad name and a missing description', () => {
    expect(() => parseSkillMd('---\ndescription: x\n---\nbody')).toThrow(/needs a name/);
    expect(() => parseSkillMd('---\nname: Bad Name\ndescription: x\n---\nbody')).toThrow(/kebab/);
    expect(() => parseSkillMd('---\nname: ok\ndescription: x\n---\n')).toThrow(/body is empty/);
  });

  it('validates names the same way the editor does', () => {
    expect(validateSkillName('good-name')).toBeNull();
    expect(validateSkillName('Good Name')).toMatch(/kebab/);
  });

  it('ships ten distinct built-in skills with real bodies', () => {
    const skills = builtinSkills();
    expect(skills).toHaveLength(10);
    expect(new Set(skills.map((s) => s.name)).size).toBe(10);
    for (const skill of skills) {
      expect(skill.body?.length ?? 0).toBeGreaterThan(120);
      expect(skill.enabled).toBe(false);
      expect(skill.description.length).toBeGreaterThan(20);
    }
  });
});

describe('installing from GitHub', () => {
  it('turns a folder link into the raw SKILL.md URL', () => {
    expect(
      skillUrlToRaw('https://github.com/owner/repo/tree/main/skills/my-skill'),
    ).toBe('https://raw.githubusercontent.com/owner/repo/main/skills/my-skill/SKILL.md');
  });

  it('turns a file link into its raw URL', () => {
    expect(skillUrlToRaw('https://github.com/o/r/blob/dev/s/SKILL.md')).toBe(
      'https://raw.githubusercontent.com/o/r/dev/s/SKILL.md',
    );
  });

  it('rejects non-https and unrelated links', () => {
    expect(() => skillUrlToRaw('http://github.com/o/r/blob/main/SKILL.md')).toThrow(/https/);
    expect(() => skillUrlToRaw('https://example.com/page')).toThrow(/GitHub/);
  });

  it('downloads, parses and scopes the skill', async () => {
    const fetchImpl = (async () =>
      new Response(doc, { status: 200, headers: { 'content-type': 'text/plain' } })) as unknown as typeof fetch;
    const skill = await fetchSkillFromUrl('https://github.com/o/r/tree/main/skills/test-skill', {
      fetchImpl,
      scope: 'project',
    });
    expect(skill.name).toBe('test-skill');
    expect(skill.scope).toBe('project');
    expect(skill.source).toBe('github');
    expect(skill.enabled).toBe(true);
    expect(skillFromParsed(parseSkillMd(doc), 'global').scope).toBe('global');
  });

  it('reports an HTTP failure instead of saving an empty skill', async () => {
    const fetchImpl = (async () => new Response('missing', { status: 404 })) as unknown as typeof fetch;
    await expect(
      fetchSkillFromUrl('https://github.com/o/r/blob/main/SKILL.md', { fetchImpl }),
    ).rejects.toThrow(/404/);
  });
});
