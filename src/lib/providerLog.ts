import { openProfileDb, type KeyValueDB } from '../storage/db';
import { PROFILE_ID } from './profile';

/**
 * Optional provider request log. It is OFF by default and deliberately stores
 * no prompts, headers, keys or response text: only which provider/model ran,
 * whether it succeeded, the HTTP status or error code, and how long it took.
 */
export const REQUEST_LOG_KEY = 'fc.requestLog';
const STORE = 'requestLog';
const MAX_ENTRIES = 200;

export interface ProviderLogEntry {
  id: string;
  at: number;
  provider: string;
  model: string;
  outcome: 'ok' | 'error';
  status?: number;
  code?: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
}

export function requestLogEnabled(): boolean {
  try {
    return localStorage.getItem(REQUEST_LOG_KEY) === 'on';
  } catch {
    return false;
  }
}

export function setRequestLogEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(REQUEST_LOG_KEY, 'on');
    else localStorage.removeItem(REQUEST_LOG_KEY);
  } catch {
    // storage unavailable
  }
}

let dbPromise: Promise<KeyValueDB> | null = null;

function database(): Promise<KeyValueDB> {
  dbPromise ??= openProfileDb(PROFILE_ID);
  return dbPromise;
}

/** Fire-and-forget: a logging failure never breaks a model turn. */
export async function recordProviderRequest(
  entry: Omit<ProviderLogEntry, 'id' | 'at'> & { at?: number },
): Promise<void> {
  if (!requestLogEnabled()) return;
  try {
    const db = await database();
    const at = entry.at ?? Date.now();
    const full: ProviderLogEntry = {
      ...entry,
      at,
      id: `${at}-${Math.random().toString(36).slice(2, 8)}`,
    };
    await db.put(STORE, full, full.id);
    const all = (await db.getAll(STORE)) as ProviderLogEntry[];
    if (all.length > MAX_ENTRIES) {
      all
        .sort((a, b) => a.at - b.at)
        .slice(0, all.length - MAX_ENTRIES)
        .forEach((old) => {
          void db.delete(STORE, old.id);
        });
    }
  } catch {
    // no IndexedDB or quota: the log is simply empty
  }
}

export async function readProviderLog(limit = 50): Promise<ProviderLogEntry[]> {
  try {
    const db = await database();
    const all = (await db.getAll(STORE)) as ProviderLogEntry[];
    return all
      .filter((entry) => entry && typeof entry.at === 'number')
      .sort((a, b) => b.at - a.at)
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function clearProviderLog(): Promise<number> {
  try {
    const db = await database();
    const all = (await db.getAll(STORE)) as ProviderLogEntry[];
    await db.clear(STORE);
    return all.length;
  } catch {
    return 0;
  }
}
