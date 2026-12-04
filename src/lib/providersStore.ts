import { builtinFreeProviders } from '../engine/providers/builtin/freeProviders';
import { presetConfig, type Preset } from '../engine/providers/builtin/presets';
import { ProviderRegistry } from '../engine/providers/registry';
import type { ProviderConfig } from '../engine/providers/types';
import type { KeyValueDB } from '../storage/db';
import { Vault } from '../storage/vault';
import { storeSecret } from '../storage/vaultDiagnostics';
import { cooldownFor, type Diagnostic } from './providerDiagnostics';

const STORAGE_KEY = 'fc.providers';

export function profileId(): string {
  try {
    return localStorage.getItem('fc.profile') || 'local';
  } catch {
    return 'local';
  }
}

/**
 * A saved profile can outlive the endpoint it was saved with. The built-in
 * definitions (address, enabled state, CORS verdict) are owned by the code; the
 * user's models, keys and cooldowns are preserved on top of them.
 */
export function mergeBuiltinDefaults(list: ProviderConfig[]): ProviderConfig[] {
  const defaults = builtinFreeProviders();
  const merged = list.map((saved) => {
    if (saved.kind !== 'builtin-free') return saved;
    const fresh = defaults.find((d) => d.id === saved.id);
    if (!fresh) return saved;
    return {
      ...saved,
      label: fresh.label,
      baseUrl: fresh.baseUrl,
      altBaseUrls: fresh.altBaseUrls,
      // A built-in that never produced a model cannot have been disabled on
      // purpose, so a fix to its default state takes effect on old profiles.
      enabled:
        saved.enabled === false && fresh.enabled && saved.models.length === 0
          ? fresh.enabled
          : saved.enabled === undefined
            ? fresh.enabled
            : saved.enabled,
      order: fresh.order,
      catalog: fresh.catalog,
      limits: fresh.limits,
      corsStatus: fresh.corsStatus,
      corsEvidence: fresh.corsEvidence,
      signupUrl: fresh.signupUrl,
      // How a built-in authenticates is owned by the code; a key the user saved
      // is kept in the vault, so the reference list can follow the code.
      auth: fresh.auth,
      keys: saved.keys.length ? saved.keys : fresh.keys,
    };
  });
  // A built-in added after this profile was created only exists in the code.
  for (const fresh of defaults) {
    if (!merged.some((p) => p.id === fresh.id)) merged.push(fresh);
  }
  return merged.sort((a, b) => a.order - b.order);
}

export function loadProviders(): ProviderConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProviderConfig[];
      if (Array.isArray(parsed) && parsed.length) return mergeBuiltinDefaults(parsed);
    }
  } catch {
    // fall through to defaults
  }
  return builtinFreeProviders();
}

export function saveProviders(list: ProviderConfig[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // storage may be unavailable; the UI surfaces the failure separately
  }
  try {
    window.dispatchEvent(new Event('fc:providers'));
  } catch {
    // no window (tests); the event is only a UI refresh hint
  }
}

const secretId = (providerId: string, keyId: string) => `provider:${providerId}:key:${keyId}`;

/** Stores the key first, independently of any connection test. */
export async function putProviderKey(
  providerId: string,
  value: string,
  deps: { db?: KeyValueDB } = {},
): Promise<void> {
  await storeSecret(profileId(), secretId(providerId, '0'), value, deps);
}

export async function removeProviderKey(providerId: string): Promise<void> {
  const vault = await Vault.open(profileId());
  await vault.delete(secretId(providerId, '0'));
}

export async function secretFor(providerId: string, keyId: string): Promise<string | undefined> {
  try {
    const vault = await Vault.open(profileId());
    return await vault.get(secretId(providerId, keyId));
  } catch {
    // No IndexedDB (blocked or unsupported): the provider must fail honestly
    // instead of throwing before its request is even made.
    return undefined;
  }
}

export function registryFor(
  list: ProviderConfig[],
  deps: { fetchImpl?: typeof fetch } = {},
): ProviderRegistry {
  return new ProviderRegistry(list, {
    getSecret: (providerId, keyId) => secretFor(providerId, keyId),
    fetchImpl: deps.fetchImpl,
  });
}

export function addPreset(list: ProviderConfig[], preset: Preset): ProviderConfig[] {
  const config = presetConfig(preset, list.length);
  config.keys = [{ id: '0', label: preset.keyLabel, enabled: true }];
  return [...list, config];
}

export interface FailureUpdate {
  failures: number;
  cooldownUntil?: number;
  lastDiagnostic?: ProviderConfig['lastDiagnostic'];
  corsStatus: ProviderConfig['corsStatus'];
}

/** Records one failure without losing the saved key or the catalog. */
export function recordProviderFailure(
  list: ProviderConfig[],
  providerId: string,
  diag: Diagnostic,
  now = Date.now(),
): ProviderConfig[] {
  return list.map((p) => {
    if (p.id !== providerId) return p;
    const failures = (p.failures ?? 0) + 1;
    const cooldown = cooldownFor(failures, diag.retryAfterMs, diag.at || now);
    const update: FailureUpdate = {
      failures,
      cooldownUntil: cooldown,
      corsStatus: diag.kind === 'cors' ? 'blocked' : p.corsStatus,
      lastDiagnostic: {
        kind: diag.kind,
        status: diag.status,
        at: diag.at,
        retryAfterMs: diag.retryAfterMs,
        message: diag.detail,
      },
    };
    return { ...p, ...update };
  });
}

export function clearProviderFailure(list: ProviderConfig[], providerId: string): ProviderConfig[] {
  return list.map((p) =>
    p.id === providerId
      ? {
          ...p,
          failures: 0,
          cooldownUntil: undefined,
          corsStatus: p.corsStatus === 'blocked' ? 'unknown' : p.corsStatus,
          lastDiagnostic: undefined,
        }
      : p,
  );
}

export function providerStatus(
  config: ProviderConfig,
): 'ready' | 'unreachable' | 'disabled' | 'unsupported' | 'untested' | 'needs-key' {
  // A CORS verdict is a fact about the service, not about this profile.
  if (config.corsStatus === 'blocked') return 'unsupported';
  if (!config.enabled) return 'disabled';
  const models = config.models.filter((m) => !m.retired);
  if (models.some((m) => m.health === 'ok')) return 'ready';
  // A catalog that loads but answers 401 on every call needs a key.
  if (models.length && models.every((m) => m.health === 'needs-key')) return 'needs-key';
  if (models.length) return 'untested';
  return config.corsStatus === 'unknown' ? 'untested' : 'unreachable';
}
