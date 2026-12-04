import type { ProviderConfig } from '../types';

/**
 * Endpoints and limits reported as of late 2026; they can change. Model ids are
 * never hard-coded — they are discovered from the live catalog (see catalog.ts).
 */
export function builtinFreeProviders(): ProviderConfig[] {
  return [
    {
      id: 'llm7',
      label: 'LLM7',
      kind: 'builtin-free',
      protocol: 'openai-compatible',
      baseUrl: 'https://api.llm7.io/v1',
      // Checked 2026-12-03: the catalog is public but every chat call answers
      // 401 "Missing API key." — the anonymous tier is gone, so this needs a
      // key. It stays enabled so the catalog and its keys are one click away.
      enabled: true,
      order: 0,
      auth: { type: 'bearer' },
      keys: [{ id: '0', label: 'LLM7 API key', enabled: true }],
      signupUrl: 'https://llm7.io',
      headers: [],
      catalog: { path: '/models', parser: 'openai', freeFilter: 'none' },
      limits: { perMinute: 30, note: 'A key is required since December 2026.' },
      quirks: {
        supportsStreamUsage: true,
        supportsParallelTools: false,
        strictTemplates: false,
      },
      corsStatus: 'unknown',
      models: [],
    },
    {
      // Checked 2026-12-03 from a real Chromium page: the gateway answers 200
      // with no Access-Control-Allow-Origin header, and its preflight answers
      // 204 without one too, so the browser blocks every call. Both hostnames
      // are the same backend. A native app is not subject to CORS, which is why
      // the owner's Android app works while this page cannot.
      id: 'kilo-free',
      label: 'Kilo Free',
      kind: 'builtin-free',
      protocol: 'openai-compatible',
      baseUrl: 'https://ai-gateway.kilo.ai/api/v1',
      altBaseUrls: ['https://api.kilo.ai/api/gateway'],
      enabled: false,
      order: 1,
      auth: { type: 'none' },
      keys: [],
      headers: [],
      catalog: { path: '/models', parser: 'kilo', freeFilter: 'suffix:free' },
      limits: { perHour: 200, note: 'Anonymous free models, about 200 requests/hour per IP.' },
      quirks: {
        supportsStreamUsage: true,
        supportsParallelTools: true,
        strictTemplates: false,
      },
      corsStatus: 'blocked',
      corsEvidence:
        'GET /models → 200, no Access-Control-Allow-Origin. OPTIONS /chat/completions → 204, no Access-Control-Allow-Origin. Both api.kilo.ai and ai-gateway.kilo.ai.',
      models: [],
    },
    {
      id: 'ovh-anon',
      label: 'OVH AI Endpoints',
      kind: 'builtin-free',
      protocol: 'openai-compatible',
      baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1',
      enabled: false,
      order: 2,
      // A `Bearer anonymous` header is rejected with 403 now; plain keyless
      // requests reach the catalog and the chat endpoint (about 2 req/min).
      auth: { type: 'none' },
      keys: [],
      headers: [],
      catalog: { path: '/models', parser: 'openai', freeFilter: 'none' },
      limits: { perMinute: 2, note: 'About 2 requests/min. Chat only.' },
      quirks: {
        supportsStreamUsage: false,
        supportsParallelTools: false,
        strictTemplates: true,
      },
      corsStatus: 'unknown',
      models: [],
    },
  ];
}

export const FREE_PROVIDER_IDS = ['kilo-free', 'llm7', 'ovh-anon'] as const;

export const FREE_SERVICE_CONSENT =
  'This is a free shared service. Your prompts and project context are sent to a third party and may be logged there. Do not send secrets.';
