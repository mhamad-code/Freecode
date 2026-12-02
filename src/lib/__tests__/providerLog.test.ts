import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const stores = new Map<string, Map<unknown, unknown>>();
  const store = (name: string) => {
    const map = stores.get(name) ?? new Map<unknown, unknown>();
    stores.set(name, map);
    return map;
  };
  return {
    stores,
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
  clearProviderLog,
  readProviderLog,
  recordProviderRequest,
  requestLogEnabled,
  setRequestLogEnabled,
} from '../providerLog';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
});

describe('provider request log', () => {
  beforeEach(() => {
    storage.clear();
    fake.stores.clear();
  });

  it('is off by default and records nothing', async () => {
    expect(requestLogEnabled()).toBe(false);
    await recordProviderRequest({ provider: 'fake', model: 'm', outcome: 'ok', latencyMs: 5 });
    expect(await readProviderLog()).toHaveLength(0);
  });

  it('records only provider, model, outcome, status, latency and tokens', async () => {
    setRequestLogEnabled(true);
    await recordProviderRequest({
      provider: 'fake',
      model: 'fake-1',
      outcome: 'error',
      status: 429,
      code: 'rate',
      latencyMs: 123,
    });
    const rows = await readProviderLog();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: 'fake', model: 'fake-1', outcome: 'error', status: 429, code: 'rate', latencyMs: 123 });
    // No secret or prompt field can slip into a row.
    expect(Object.keys(rows[0]).sort()).toEqual(
      ['at', 'code', 'id', 'latencyMs', 'model', 'outcome', 'provider', 'status'].sort(),
    );
  });

  it('returns newest first and clears', async () => {
    setRequestLogEnabled(true);
    await recordProviderRequest({ provider: 'a', model: '1', outcome: 'ok', latencyMs: 1, at: 1000 });
    await recordProviderRequest({ provider: 'b', model: '2', outcome: 'ok', latencyMs: 2, at: 2000 });
    const rows = await readProviderLog();
    expect(rows.map((row) => row.provider)).toEqual(['b', 'a']);
    expect(await clearProviderLog()).toBeGreaterThanOrEqual(2);
    expect(await readProviderLog()).toHaveLength(0);
  });

  it('can be turned off again', () => {
    setRequestLogEnabled(true);
    expect(requestLogEnabled()).toBe(true);
    setRequestLogEnabled(false);
    expect(requestLogEnabled()).toBe(false);
  });
});
