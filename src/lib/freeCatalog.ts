import { ProviderError } from '../engine/providers/errors';
import { isStale } from '../engine/providers/catalog';
import type { ProviderConfig } from '../engine/providers/types';
import { recordRequest } from './requestCounter';
import { catalogUrl, cooldownFor } from './providerDiagnostics';
import { loadProviders, registryFor, saveProviders } from './providersStore';

export interface FreeCatalogResult {
  providerId: string;
  ok: boolean;
  models: number;
  error?: string;
  skipped?: 'blocked' | 'disabled' | 'fresh';
}

export interface RefreshOptions {
  fetchImpl?: typeof fetch;
  /** Refresh even when the stored catalog is younger than the TTL. */
  force?: boolean;
  now?: number;
}

/**
 * Loads the catalog of every enabled keyless provider once per TTL, so a
 * fresh profile never shows "0 models" until someone presses a button.
 *
 * A CORS-blocked service is skipped instead of retried: the verdict is a fact
 * about the service (see `freeProviders.ts`), not a temporary failure.
 */
export async function refreshFreeCatalogs(
  options: RefreshOptions = {},
): Promise<FreeCatalogResult[]> {
  const now = options.now ?? Date.now();
  const list = loadProviders();
  const targets = list.filter(
    (p) => p.kind === 'builtin-free' && p.enabled && p.corsStatus !== 'blocked',
  );
  if (!targets.length) return [];

  const registry = registryFor(list, { fetchImpl: options.fetchImpl });
  const results: FreeCatalogResult[] = [];
  let changed = false;

  for (const provider of targets) {
    if (provider.cooldownUntil && provider.cooldownUntil > now) {
      results.push({ providerId: provider.id, ok: false, models: provider.models.length, skipped: 'fresh' });
      continue;
    }
    if (!options.force && provider.models.length && !isStale(provider.lastCatalogAt, now)) {
      results.push({ providerId: provider.id, ok: true, models: provider.models.length, skipped: 'fresh' });
      continue;
    }
    recordRequest(provider.id);
    try {
      await registry.refreshCatalog(provider.id);
      results.push({ providerId: provider.id, ok: true, models: provider.models.length });
      changed = true;
    } catch (err) {
      const code = (err as ProviderError)?.code ?? 'network';
      const status = (err as ProviderError)?.status;
      const message = err instanceof Error ? err.message : String(err);
      const failures = (provider.failures ?? 0) + 1;
      provider.failures = failures;
      provider.cooldownUntil =
        code === 'cors'
          ? undefined
          : cooldownFor(failures, (err as ProviderError)?.retryAfterMs, now);
      provider.lastDiagnostic = {
        kind: code === 'cors' ? 'cors' : code === 'rate' ? 'rate' : code === 'auth' ? 'auth' : 'failed',
        status,
        at: now,
        message: `${catalogUrl(provider)} → ${message}`,
      };
      if (code === 'cors') {
        // A real browser blocked it: record it and stop asking.
        provider.corsStatus = 'blocked';
        provider.corsEvidence = `GET ${catalogUrl(provider)} failed in the browser with a CORS error (${message}).`;
      }
      results.push({ providerId: provider.id, ok: false, models: provider.models.length, error: message });
      changed = true;
    }
  }

  if (changed) saveProviders(list);
  return results;
}

/** Chat models this profile can actually pick right now (keyless). */
export function keylessModelCount(list: ProviderConfig[] = loadProviders()): number {
  return list
    .filter((p) => p.enabled && p.kind === 'builtin-free' && p.auth.type === 'none' && p.corsStatus !== 'blocked')
    .reduce((sum, p) => sum + p.models.filter((m) => !m.retired && m.kind === 'chat').length, 0);
}
