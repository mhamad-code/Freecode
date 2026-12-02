import { describe, expect, it, vi } from 'vitest';
import { INTEGRATION_CATALOG } from '../integrations';
import {
  INTEGRATION_SPECS,
  hasIntegrationToken,
  integrationBasis,
  saveIntegrationToken,
  testIntegration,
} from '../integrationRegistry';

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('integration registry', () => {
  it('has a spec with a CORS verdict for every catalog entry', () => {
    for (const integration of INTEGRATION_CATALOG) {
      const spec = INTEGRATION_SPECS[integration.id];
      expect(spec, integration.id).toBeDefined();
      expect(['ready', 'soon', 'proxy']).toContain(spec.basis);
      expect(spec.reason.length).toBeGreaterThan(10);
      if (spec.basis === 'ready') {
        expect(spec.probe, `${integration.id} is ready but has no probe`).toBeDefined();
        expect(spec.cors?.allowed, `${integration.id} is ready but CORS was not verified`).toBe(true);
      }
      if (spec.basis !== 'ready') expect(spec.probe).toBeUndefined();
    }
  });

  it('records the CORS evidence date', () => {
    expect(INTEGRATION_SPECS.github.cors).toMatchObject({ allowed: true, checked: '2026-12-02' });
    expect(INTEGRATION_SPECS.supabase.cors).toBeUndefined();
    expect(integrationBasis('stripe')).toBe('proxy');
    expect(integrationBasis('gmail')).toBe('soon');
    expect(integrationBasis('linear')).toBe('ready');
  });

  it('verifies GitHub with the real token header', async () => {
    const fetchImpl = vi.fn(async () => reply({ login: 'octocat' }));
    const label = await testIntegration('github', { token: ' ghp_test ' }, fetchImpl as unknown as typeof fetch);
    expect(label).toBe('octocat');
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.headers).toMatchObject({ authorization: 'Bearer ghp_test' });
  });

  it('rejects a bad Slack token using the real error field', async () => {
    const fetchImpl = vi.fn(async () => reply({ ok: false, error: 'invalid_auth' }));
    await expect(
      testIntegration('slack', { token: 'xoxb-bad' }, fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow(/invalid_auth/);
  });

  it('reports HTTP failures with the server message', async () => {
    const fetchImpl = vi.fn(async () => reply({ message: 'Invalid token' }, 401));
    await expect(
      testIntegration('vercel', { token: 'nope' }, fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow(/HTTP 401.*Invalid token/);
  });

  it('reads a Linear GraphQL error instead of a fake success', async () => {
    const fetchImpl = vi.fn(async () => reply({ errors: [{ message: 'Authentication required' }] }));
    await expect(
      testIntegration('linear', { token: 'bad' }, fetchImpl as unknown as typeof fetch),
    ).rejects.toThrow(/Authentication required/);
  });

  it('refuses to connect a proxy-only service', async () => {
    await expect(testIntegration('supabase', { token: 'x' })).rejects.toThrow(/cannot be connected/i);
  });

  it('keeps integration tokens in sessionStorage only', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    saveIntegrationToken('linear', JSON.stringify({ token: 'lin_x' }));
    expect(hasIntegrationToken('linear')).toBe(true);
    expect(storage.get('fc.integration.token.linear')).toContain('lin_x');
    saveIntegrationToken('linear', '');
    expect(hasIntegrationToken('linear')).toBe(false);
    vi.unstubAllGlobals();
  });
});
