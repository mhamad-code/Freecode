import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const records = new Map<string, Map<unknown, unknown>>();
  const store = (name: string) => {
    const map = records.get(name) ?? new Map<unknown, unknown>();
    records.set(name, map);
    return map;
  };
  return {
    records,
    db: {
      get: async (name: string, key: unknown) => store(name).get(key),
      put: async (name: string, value: unknown, key?: unknown) => {
        store(name).set(key ?? value, value);
      },
      delete: async (name: string, key: unknown) => {
        store(name).delete(key);
      },
      getAll: async (name: string) => [...store(name).values()],
      getAllFromIndex: async () => [],
      clear: async (name: string) => {
        store(name).clear();
      },
    },
  };
});

vi.mock('../../storage/db', () => ({ openProfileDb: async () => fake.db }));

import {
  hydrateSkills,
  LEGACY_SKILLS_KEY,
  readStoredSkills,
  saveSkills,
  SKILLS_RECORD,
  SKILLS_STORE,
} from '../skills';
import type { Skill } from '../types';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
});

const skill = (overrides: Partial<Skill> = {}): Skill => ({
  id: 'my-skill',
  name: 'my-skill',
  description: 'When to use it',
  enabled: true,
  scope: 'global',
  used: 0,
  body: '# My skill',
  source: 'user',
  ...overrides,
});

describe('skills in IndexedDB', () => {
  beforeEach(() => {
    storage.clear();
    fake.records.clear();
  });

  it('writes and reads the installed list from the skills store', async () => {
    await saveSkills([skill()]);
    expect(fake.records.get(SKILLS_STORE)?.get(SKILLS_RECORD)).toEqual([skill()]);
    expect(await readStoredSkills()).toEqual([skill()]);
  });

  it('migrates the old localStorage list once and removes it', async () => {
    storage.set(
      LEGACY_SKILLS_KEY,
      JSON.stringify([skill({ id: 'debugging', name: 'debugging', body: '' })]),
    );
    const merged = await hydrateSkills();
    expect(storage.has(LEGACY_SKILLS_KEY)).toBe(false);
    const debugging = merged.find((entry) => entry.id === 'debugging');
    expect(debugging?.enabled).toBe(true);
    // A stored built-in without a body still gets the built-in body.
    expect(debugging?.body?.length).toBeGreaterThan(50);
    expect(await readStoredSkills()).toHaveLength(1);
  });

  it('prefers IndexedDB over a stale legacy value', async () => {
    await saveSkills([skill({ name: 'stored-skill' })]);
    storage.set(LEGACY_SKILLS_KEY, JSON.stringify([skill({ name: 'legacy-skill' })]));
    const merged = await hydrateSkills();
    expect(merged.some((entry) => entry.name === 'stored-skill')).toBe(true);
    expect(merged.some((entry) => entry.name === 'legacy-skill')).toBe(false);
    // A legacy key is only touched when there is nothing stored.
    expect(storage.has(LEGACY_SKILLS_KEY)).toBe(true);
  });

  it('always includes the ten built-ins', async () => {
    const merged = await hydrateSkills();
    expect(merged.filter((entry) => entry.source === 'builtin')).toHaveLength(10);
  });
});
