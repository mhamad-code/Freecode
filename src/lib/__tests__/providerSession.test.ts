import { describe, expect, it } from 'vitest';
import { parseCatalog, parseOpenAICatalog } from '../../engine/providers/catalog';
import { providerFunnel } from '../modelCatalog';
import { mergeBuiltinDefaults, providerStatus } from '../providersStore';
import { builtinFreeProviders } from '../../engine/providers/builtin/freeProviders';
import { splitCommand, startProcess } from '../../runtime/processes';
import { projectCommand } from '../../runtime';
import type { ModelInfo, ProviderConfig } from '../../engine/providers/types';

const llm7Entry = {
  id: 'Qwen3.8-Flash',
  object: 'model',
  model_type: 'chat',
  schema_endpoints: '["openai"]',
  tier: 'pro',
  pricing: { input: 0.12, output: 0.42, currency: 'USD' },
  modalities: { input: ['text', 'image'], output: ['text'] },
  context_window: { tokens: 512000, chars: null },
  tools_calling: true,
  reasoning: true,
};

describe('LLM7 catalog shape', () => {
  it('reads context_window.tokens, tools_calling, the nested modalities and the double-encoded endpoints', () => {
    const [model] = parseOpenAICatalog({ object: 'list', data: [llm7Entry] });
    expect(model.id).toBe('Qwen3.8-Flash');
    expect(model.contextWindow).toBe(512000);
    expect(model.tools).toBe(true);
    expect(model.reasoning).toBe(true);
    expect(model.vision).toBe(true);
    expect(model.kind).toBe('chat');
    expect(model.pricing).toEqual({ in: 0.12, out: 0.42 });
  });

  it('keeps an audio model out of the chat list even with an openai endpoint string', () => {
    const [model] = parseOpenAICatalog({
      data: [
        {
          id: 'Voxtral-Mini-3B-2507',
          model_type: 'audio_to_text',
          schema_endpoints: '["audio"]',
          modalities: { input: ['audio'], output: ['text'] },
        },
      ],
    });
    expect(model.kind).toBe('audio');
  });

  it('parses a whole 89-model page without dropping entries', () => {
    const data = Array.from({ length: 89 }, (_, i) => ({ ...llm7Entry, id: `m${i}` }));
    expect(parseCatalog('openai', { object: 'list', data })).toHaveLength(89);
  });
});

const model = (id: string, extra: Partial<ModelInfo> = {}): ModelInfo => ({
  id,
  label: id,
  tools: 'unknown',
  reasoning: 'unknown',
  vision: 'unknown',
  provenance: { tools: 'inferred', reasoning: 'inferred', vision: 'inferred' },
  ...extra,
});

const provider = (extra: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id: 'llm7',
  label: 'LLM7',
  kind: 'builtin-free',
  protocol: 'openai-compatible',
  baseUrl: 'https://api.llm7.io/v1',
  enabled: true,
  order: 0,
  auth: { type: 'none' },
  keys: [],
  headers: [],
  catalog: { path: '/models', parser: 'openai' },
  quirks: { supportsStreamUsage: false, supportsParallelTools: false, strictTemplates: false },
  corsStatus: 'ok',
  models: [],
  ...extra,
});

describe('provider funnel', () => {
  it('explains every drop instead of showing an unexplained zero', () => {
    const funnel = providerFunnel(
      provider({
        models: [
          model('chat-a', { kind: 'chat' }),
          model('chat-b', { kind: 'chat', health: 'failed' }),
          model('audio', { kind: 'audio' }),
          model('needs-key', { kind: 'chat', health: 'needs-key' }),
        ],
      }),
    );
    expect(funnel.fetched).toBe(4);
    expect(funnel.chat).toBe(3);
    expect(funnel.usable).toBe(1);
    expect(funnel.testedFailed).toBe(1);
    expect(funnel.needsKey).toBe(1);
    expect(funnel.reasons.map((r) => r.key)).toContain('funnel.nonChat');
    expect(funnel.reasons.map((r) => r.key)).toContain('funnel.failed');
  });

  it('reports an empty catalog with its own reason', () => {
    const funnel = providerFunnel(provider());
    expect(funnel.fetched).toBe(0);
    expect(funnel.reasons).toEqual([{ key: 'funnel.empty', count: 0 }]);
  });
});

describe('built-in provider defaults', () => {
  it('ships LLM7 enabled and Kilo marked as browser-unsupported with evidence', () => {
    const defaults = builtinFreeProviders();
    const llm7 = defaults.find((p) => p.id === 'llm7')!;
    const kilo = defaults.find((p) => p.id === 'kilo-free')!;
    expect(llm7.enabled).toBe(true);
    expect(kilo.corsStatus).toBe('blocked');
    expect(kilo.baseUrl).toBe('https://ai-gateway.kilo.ai/api/v1');
    expect(kilo.altBaseUrls).toContain('https://api.kilo.ai/api/gateway');
    expect(kilo.corsEvidence).toContain('Access-Control-Allow-Origin');
  });

  it('moves an old profile to the new address and re-enables a built-in that never worked', () => {
    const old: ProviderConfig[] = [
      provider({ id: 'llm7', enabled: false, models: [] }),
      provider({
        id: 'kilo-free',
        baseUrl: 'https://api.kilo.ai/api/gateway',
        corsStatus: 'unknown',
        enabled: true,
      }),
    ];
    const merged = mergeBuiltinDefaults(old);
    expect(merged.find((p) => p.id === 'llm7')?.enabled).toBe(true);
    const kilo = merged.find((p) => p.id === 'kilo-free')!;
    expect(kilo.baseUrl).toBe('https://ai-gateway.kilo.ai/api/v1');
    expect(kilo.corsStatus).toBe('blocked');
    // A provider added later in code is present in an old profile too.
    expect(merged.some((p) => p.id === 'ovh-anon')).toBe(true);
  });

  it('keeps a provider the user disabled after it worked', () => {
    const saved = [provider({ id: 'llm7', enabled: false, models: [model('kept')] })];
    expect(mergeBuiltinDefaults(saved).find((p) => p.id === 'llm7')?.enabled).toBe(false);
  });

  it('never says ready or unreachable for a CORS-blocked service', () => {
    expect(providerStatus(provider({ corsStatus: 'blocked' }))).toBe('unsupported');
    expect(providerStatus(provider({ models: [model('a')] }))).toBe('untested');
    expect(providerStatus(provider({ models: [model('a', { health: 'ok' })] }))).toBe('ready');
    expect(providerStatus(provider({ models: [model('a', { health: 'needs-key' })] }))).toBe('needs-key');
    expect(providerStatus(provider({ corsStatus: 'unknown' }))).toBe('untested');
    // A catalog that loaded but returned nothing is not silently "ready".
    expect(providerStatus(provider())).toBe('unreachable');
    expect(providerStatus(provider({ enabled: false }))).toBe('disabled');
  });
});

describe('project run', () => {
  it('splits a command line with quotes', () => {
    expect(splitCommand("npm run dev -- --host '0.0.0.0'")).toEqual([
      'npm',
      'run',
      'dev',
      '--',
      '--host',
      '0.0.0.0',
    ]);
  });

  it('uses the project script, then a server entry, and null for a static page', () => {
    expect(projectCommand({ 'package.json': '{"scripts":{"dev":"vite"}}' })?.label).toBe('npm run dev');
    expect(projectCommand({ 'package.json': '{"scripts":{"start":"node s.js"}}' })?.label).toBe('npm start');
    expect(projectCommand({ 'server.js': 'http.createServer()' })?.label).toBe('node server.js');
    expect(projectCommand({ 'index.html': '<h1>hi</h1>' })).toBeNull();
  });

  it('ignores a broken package.json and falls back', () => {
    expect(projectCommand({ 'package.json': '{oops', 'index.js': 'x' })?.label).toBe('node index.js');
  });

  it('refuses to start a process before the runtime is booted', async () => {
    await expect(startProcess('npm', ['run', 'dev'])).rejects.toThrow(/runtime is not booted/i);
  });
});
