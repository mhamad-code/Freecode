import { describe, expect, it } from 'vitest';
import { ar } from '../i18n';

/**
 * S1 language hygiene: the Arabic UI must not leak untranslated English.
 * Proper nouns, product names and code identifiers are allowed; anything else
 * that is four Latin letters or more fails, so a new key cannot slip through.
 */
const ALLOW = new Set(
  [
    // Products and brands
    'freecode',
    'github',
    'google',
    'gmail',
    'drive',
    'sites',
    'stackblitz',
    'cloudflare',
    'firebase',
    'chrome',
    'safari',
    'openrouter',
    'gemini',
    'anthropic',
    'openai',
    'deepseek',
    'groq',
    'mistral',
    'ollama',
    'llama',
    'qwen',
    'gemma',
    'kilo',
    'lmstudio',
    // Technologies, formats and identifiers
    'agents',
    'json',
    'http',
    'https',
    'skill',
    'indexeddb',
    'sessionstorage',
    'localstorage',
    'oauth',
    'cors',
    'mcpservers',
    'webcontainers',
    'webcontainer',
    'localhost',
    'streamable',
    'stdio',
    'webhooks',
    'sharedarraybuffer',
    'webcrypto',
    'node',
    'license',
    'delete',
    'api',
    'mcp',
    'sse',
    'url',
    'urls',
    'css',
    'html',
    'markdown',
    'npm',
    'git',
    'commit',
    'commits',
    'kebab',
    'case',
    'main',
    'dist',
    'owner',
    'tree',
    'path',
    'branch',
    'merge',
    'diff',
    'pull',
    'request',
    'base64',
    'utf',
    'sha',
    'opfs',
    'pwa',
    'ide',
    'cli',
    'token',
    'tokens',
    // Command syntax and code identifiers shown verbatim
    'mode',
    'build',
    'plan',
    'mission',
    'skills',
    'model',
    'rules',
    'name',
    'utils',
    'front',
    'matter',
    'repo',
    'githubusercontent',
    'speech',
    'command',
    'simple',
    'icons',
    // Keyboard keys
    'enter',
    'shift',
    'esc',
    'alt',
    'ctrl',
  ].map((w) => w.toLowerCase()),
);

describe('Arabic text hygiene', () => {
  it('has no untranslated Latin words outside the allowlist', () => {
    const offenders: string[] = [];
    for (const [key, value] of Object.entries(ar)) {
      const clean = value.replace(/\{[^}]*\}/g, ' ').replace(/`[^`]*`/g, ' ');
      for (const word of clean.match(/[A-Za-z]{4,}/g) ?? []) {
        if (!ALLOW.has(word.toLowerCase())) offenders.push(`${key}: ${word}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('never leaves developer-phase wording in the Arabic UI', () => {
    const phase = /مرحلة (المصادقة|Git|المشاريع|المهارات|MCP)|قريباً مع مرحلة/;
    const offenders = Object.entries(ar).filter(([, value]) => phase.test(value)).map(([key]) => key);
    expect(offenders).toEqual([]);
  });
});
