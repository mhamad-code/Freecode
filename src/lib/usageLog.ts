import type { UsageReport } from './types';
import { loadProviders } from './providersStore';

export interface UsageEntry {
  at: number;
  provider: string;
  model: string;
  input: number;
  output: number;
  cached: number;
  cost: number;
}

const KEY = 'fc.usage.log';
const MAX_ENTRIES = 2000;

export function readUsageLog(): UsageEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is UsageEntry =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as UsageEntry).at === 'number' &&
        typeof (entry as UsageEntry).input === 'number',
    );
  } catch {
    return [];
  }
}

export function clearUsageLog(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // storage unavailable
  }
}

/**
 * Records one real model request. Pricing comes from the provider's catalog
 * (per 1M tokens); an unknown model costs 0 and says so by staying 0.
 */
export function recordUsage(entry: {
  provider: string;
  model: string;
  input: number;
  output: number;
  cached?: number;
  at?: number;
}): UsageEntry {
  const provider = loadProviders().find((p) => p.id === entry.provider);
  const model = provider?.models.find((m) => m.id === entry.model);
  const inPrice = model?.pricing?.in ?? 0;
  const outPrice = model?.pricing?.out ?? 0;
  const cachePrice = model?.pricing?.cacheRead ?? inPrice;
  const cached = entry.cached ?? 0;
  const cost =
    ((entry.input - Math.min(cached, entry.input)) * inPrice + cached * cachePrice + entry.output * outPrice) /
    1_000_000;
  const record: UsageEntry = {
    at: entry.at ?? Date.now(),
    provider: entry.provider,
    model: entry.model,
    input: entry.input,
    output: entry.output,
    cached,
    cost: Number.isFinite(cost) ? Number(cost.toFixed(6)) : 0,
  };
  try {
    const log = readUsageLog();
    log.push(record);
    localStorage.setItem(KEY, JSON.stringify(log.slice(-MAX_ENTRIES)));
  } catch {
    // storage unavailable: the current session still shows live counts
  }
  return record;
}

const dayKey = (at: number) => {
  const date = new Date(at);
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

const compact = (value: number): string =>
  value >= 1_000_000
    ? `${(value / 1_000_000).toFixed(1)}M`
    : value >= 1000
      ? `${(value / 1000).toFixed(1)}k`
      : `${Math.round(value)}`;

/** Everything the Usage screen shows, derived from the stored request log. */
export function usageReport(now = Date.now()): UsageReport {
  const log = readUsageLog();
  const byDay = new Map<string, { requests: number; tokens: number }>();
  for (const entry of log) {
    const key = dayKey(entry.at);
    const cell = byDay.get(key) ?? { requests: 0, tokens: 0 };
    cell.requests += 1;
    cell.tokens += entry.input + entry.output;
    byDay.set(key, cell);
  }

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const heat = [];
  for (let offset = 364; offset >= 0; offset--) {
    const date = new Date(start.getTime() - offset * 86_400_000);
    const key = dayKey(date.getTime());
    heat.push({ date: key, minutes: byDay.get(key)?.requests ?? 0 });
  }

  const bars: number[] = [];
  for (let offset = 13; offset >= 0; offset--) {
    const date = new Date(start.getTime() - offset * 86_400_000);
    bars.push(byDay.get(dayKey(date.getTime()))?.tokens ?? 0);
  }
  const maxBar = Math.max(1, ...bars);
  const normalized = bars.map((value) => Math.round((value / maxBar) * 100));

  let current = 0;
  for (let offset = 0; offset < 3650; offset++) {
    const date = new Date(start.getTime() - offset * 86_400_000);
    if (byDay.has(dayKey(date.getTime()))) current += 1;
    else if (offset > 0) break;
    else continue;
  }
  // A day with no request yet today should not break yesterday's streak.
  if (current === 0) {
    let offset = 1;
    while (offset < 3650) {
      const date = new Date(start.getTime() - offset * 86_400_000);
      if (!byDay.has(dayKey(date.getTime()))) break;
      current += 1;
      offset += 1;
    }
  }

  const sorted = [...byDay.keys()].sort();
  let longest = 0;
  let run = 0;
  let previous = 0;
  for (const key of sorted) {
    const time = new Date(`${key}T00:00:00`).getTime();
    run = previous && time - previous === 86_400_000 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = time;
  }

  const input = log.reduce((sum, entry) => sum + entry.input, 0);
  const output = log.reduce((sum, entry) => sum + entry.output, 0);
  const cached = log.reduce((sum, entry) => sum + entry.cached, 0);
  return {
    messages: log.length,
    tokens: compact(input + output),
    input: compact(input),
    output: compact(output),
    cached: compact(cached),
    bars: normalized,
    streak: { current, longest, active: byDay.size },
    heat,
  };
}

export function usageCost(now = Date.now()): number {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return readUsageLog()
    .filter((entry) => entry.at >= start.getTime() - 30 * 86_400_000)
    .reduce((sum, entry) => sum + entry.cost, 0);
}
