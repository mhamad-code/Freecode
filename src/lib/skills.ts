import { builtinSkills } from './builtinSkills';
import type { Skill } from './types';
import { openProfileDb, type KeyValueDB } from '../storage/db';
import { PROFILE_ID } from './profile';

/** Skills live in IndexedDB now; the old localStorage key is migrated once. */
export const SKILLS_STORE = 'skills';
export const SKILLS_RECORD = 'list';
export const LEGACY_SKILLS_KEY = 'fc.skills';
export const SKILL_MAX_BODY = 24_000;

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface ParsedSkill {
  name: string;
  description: string;
  body: string;
  license?: string;
}

/** Parses the YAML front matter + Markdown body of a SKILL.md file. */
export function parseSkillMd(text: string): ParsedSkill {
  const source = text.replace(/\r\n/g, '\n');
  if (!source.startsWith('---\n')) {
    throw new Error('SKILL.md must start with a "---" front matter block.');
  }
  const end = source.indexOf('\n---', 4);
  if (end === -1) throw new Error('The front matter block is not closed with "---".');
  const front = source.slice(4, end);
  const body = source.slice(end + 4).replace(/^\n+/, '').trim();
  const fields: Record<string, string> = {};
  for (const line of front.split('\n')) {
    const match = /^([a-zA-Z][\w-]*):\s*(.*)$/.exec(line.trim());
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    fields[match[1].toLowerCase()] = value;
  }
  const name = (fields.name ?? '').trim();
  const description = (fields.description ?? '').trim();
  if (!name) throw new Error('The front matter needs a name.');
  if (!NAME.test(name)) {
    throw new Error('The skill name must be kebab-case (letters, digits and single hyphens).');
  }
  if (!description) throw new Error('The front matter needs a description.');
  if (!body) throw new Error('The skill body is empty.');
  if (body.length > SKILL_MAX_BODY) {
    throw new Error(`The skill body is larger than ${SKILL_MAX_BODY} characters.`);
  }
  return { name, description, body, license: fields.license };
}

/** The canonical SKILL.md text for a skill (used by Edit and Upload). */
export function toSkillMd(skill: Pick<Skill, 'name' | 'description' | 'body' | 'license'>): string {
  const lines = ['---', `name: ${skill.name}`, `description: ${skill.description}`];
  if (skill.license) lines.push(`license: ${skill.license}`);
  lines.push('---', '', skill.body ?? '');
  return lines.join('\n');
}

/** Turns a parsed document into a stored skill in the requested scope. */
export function skillFromParsed(
  parsed: ParsedSkill,
  scope: Skill['scope'],
  source: Skill['source'] = 'user',
): Skill {
  return {
    id: parsed.name,
    name: parsed.name,
    description: parsed.description,
    enabled: true,
    scope,
    used: 0,
    body: parsed.body,
    license: parsed.license,
    source,
    installedAt: Date.now(),
  };
}

/**
 * Accepts a github.com blob/tree URL, a raw.githubusercontent.com URL or any
 * https URL that returns a Markdown file, and returns the SKILL.md text.
 */
export function skillUrlToRaw(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Enter a full https URL.');
  }
  if (url.protocol !== 'https:') throw new Error('Only https URLs are accepted.');
  if (url.hostname === 'raw.githubusercontent.com') return url.toString();
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') {
    if (/\.md$/i.test(url.pathname)) return url.toString();
    throw new Error('Paste a GitHub link to a SKILL.md file or its folder.');
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 4) throw new Error('That GitHub link is not a file or folder.');
  const [owner, repo, kind, ...rest] = parts;
  if (kind !== 'blob' && kind !== 'tree') {
    throw new Error('Open the SKILL.md file or its folder on GitHub, then copy the address.');
  }
  // .../blob/<ref>/<path> or .../tree/<ref>/<path>
  const [ref, ...path] = rest;
  let file = path.join('/');
  if (kind === 'tree' || !/\.md$/i.test(file)) file = `${file ? `${file}/` : ''}SKILL.md`;
  return `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${file}`;
}

export async function fetchSkillFromUrl(
  input: string,
  deps: { fetchImpl?: typeof fetch; scope?: Skill['scope'] } = {},
): Promise<Skill> {
  const raw = skillUrlToRaw(input);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const response = await fetchImpl(raw, { headers: { accept: 'text/plain' } });
  if (!response.ok) throw new Error(`The file could not be downloaded (HTTP ${response.status}).`);
  const text = await response.text();
  if (text.length > SKILL_MAX_BODY + 2000) throw new Error('That SKILL.md is too large.');
  return skillFromParsed(parseSkillMd(text), deps.scope ?? 'global', 'github');
}

/** Keeps only entries that look like a skill; older records stay readable. */
export function normalizeSkills(raw: unknown): Skill[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is Skill =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as Skill).name === 'string' &&
      typeof (entry as Skill).description === 'string',
  );
}

/** Built-ins merged with what the user installed (user entries win). */
export function mergeSkills(saved: Skill[]): Skill[] {
  const byId = new Map<string, Skill>();
  for (const skill of builtinSkills()) byId.set(skill.id, skill);
  for (const skill of normalizeSkills(saved)) {
    const base = byId.get(skill.id);
    if (base && base.source === 'builtin' && !skill.body) {
      byId.set(skill.id, { ...base, ...skill, body: base.body });
    } else {
      byId.set(skill.id, skill);
    }
  }
  return [...byId.values()];
}

async function skillsDb(db?: KeyValueDB): Promise<KeyValueDB> {
  return db ?? openProfileDb(PROFILE_ID);
}

/** The stored list only (no built-ins); used by export and migration tests. */
export async function readStoredSkills(db?: KeyValueDB): Promise<Skill[]> {
  const handle = await skillsDb(db);
  return normalizeSkills(await handle.get(SKILLS_STORE, SKILLS_RECORD));
}

export async function saveSkills(list: Skill[], db?: KeyValueDB): Promise<void> {
  const handle = await skillsDb(db);
  await handle.put(SKILLS_STORE, list, SKILLS_RECORD);
}

/** Reads and removes the old localStorage list, if there is one. */
export function takeLegacySkills(): Skill[] | null {
  try {
    const raw = localStorage.getItem(LEGACY_SKILLS_KEY);
    if (!raw) return null;
    localStorage.removeItem(LEGACY_SKILLS_KEY);
    const saved = normalizeSkills(JSON.parse(raw) as unknown);
    return saved.length ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Startup read: IndexedDB first, then a one-time migration of the
 * localStorage list written by earlier builds.
 */
export async function hydrateSkills(db?: KeyValueDB): Promise<Skill[]> {
  const handle = await skillsDb(db);
  let saved = normalizeSkills(await handle.get(SKILLS_STORE, SKILLS_RECORD));
  if (!saved.length) {
    const legacy = takeLegacySkills();
    if (legacy?.length) {
      saved = legacy;
      await handle.put(SKILLS_STORE, legacy, SKILLS_RECORD);
    }
  }
  return mergeSkills(saved);
}

/** The installed entries, for the `.freecode` archive. */
export async function skillsForArchive(): Promise<Skill[]> {
  try {
    return await readStoredSkills();
  } catch {
    return [];
  }
}

export function enabledSkills(list: Skill[]): Skill[] {
  return list.filter((skill) => skill.enabled && skill.body);
}

/** The skills the agent is told about (name + when to use it). */
export function skillPromptList(list: Skill[]): { name: string; description: string }[] {
  return enabledSkills(list).map(({ name, description }) => ({ name, description }));
}

export function skillByName(list: Skill[], name: string): Skill | undefined {
  const wanted = name.trim().toLowerCase();
  return list.find((skill) => skill.name === wanted || skill.id === wanted);
}

export function validateSkillName(name: string): string | null {
  if (!NAME.test(name)) return 'Use kebab-case: lowercase letters, digits and single hyphens.';
  return null;
}
