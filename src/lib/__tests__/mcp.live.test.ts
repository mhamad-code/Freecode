import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { McpClient, mcpAgentTools, testMcpServer } from '../mcp';
import type { McpServer } from '../types';

/**
 * Real HTTP check against `scripts/fake-mcp.mjs`: the same server the browser
 * E2E suite uses. No browser is needed here, so the protocol paths are still
 * exercised with real sockets, SSE framing and the token header.
 */
const PORT = 3224;
const BASE = `http://127.0.0.1:${PORT}`;
const HEADER = { name: 'Authorization', value: 'Bearer test-token' };

type Child = { kill: () => void };
let child: Child | undefined;

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const res = await fetch(`${BASE}/__log`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('fake MCP server did not start');
}

beforeAll(async () => {
  // No @types/node in this browser project: the specifier is resolved at run
  // time, which keeps `tsc -b` happy without a Node type dependency.
  const specifier = 'node:child_process';
  const { spawn } = (await import(/* @vite-ignore */ specifier)) as {
    spawn: (
      command: string,
      args: string[],
      options?: { stdio?: string },
    ) => { kill: () => void };
  };
  const nodeProcess = (globalThis as { process?: { execPath: string } }).process;
  child = spawn(nodeProcess?.execPath ?? 'node', ['scripts/fake-mcp.mjs', String(PORT)], {
    stdio: 'ignore',
  });
  await waitForServer();
}, 20_000);

afterAll(() => {
  child?.kill();
});

describe('MCP over real HTTP (fake server)', () => {
  it('requires the token header', async () => {
    const res = await fetch(`${BASE}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
  });

  it('initializes, lists tools and calls one over Streamable HTTP', async () => {
    const client = new McpClient(`${BASE}/mcp`, 'http', { header: HEADER });
    const init = await client.initialize();
    expect(init.protocolVersion).toBe('2025-06-18');
    const tools = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(['echo', 'fail', 'now']);
    const result = await client.callTool('echo', { text: 'real socket' });
    expect(result).toEqual({ text: 'ECHO: real socket', isError: false });
  });

  it('reports latency and the tool list through testMcpServer', async () => {
    const result = await testMcpServer(
      { id: 'fake', name: 'files', url: `${BASE}/mcp`, transport: 'HTTP' },
      { header: HEADER },
    );
    expect(result.ok).toBe(true);
    expect(result.tools).toHaveLength(3);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('works over the legacy SSE transport', async () => {
    const client = new McpClient(`${BASE}/sse`, 'sse', { header: HEADER });
    await client.initialize();
    const tools = await client.listTools();
    expect(tools.map((tool) => tool.name)).toContain('echo');
    const result = await client.callTool('now', {});
    expect(result.isError).toBe(false);
    expect(result.text).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('feeds the agent tool wrapper a real remote answer', async () => {
    const server: McpServer = {
      id: 's1',
      name: 'files',
      transport: 'HTTP',
      status: 'connected',
      url: `${BASE}/mcp`,
      command: `${BASE}/mcp`,
      policy: 'ask',
      headerName: 'Authorization',
      tools: [{ name: 'echo', enabled: true, policy: 'ask' }],
    };
    // The header is normally read from sessionStorage; pass it explicitly here.
    const tools = mcpAgentTools([server], { headerFor: () => HEADER.value });
    const output = await tools[0].run({ text: 'through the agent' }, {});
    expect(output).toContain('UNTRUSTED MCP OUTPUT');
    expect(output).toContain('ECHO: through the agent');
  });
});
