#!/usr/bin/env node
/**
 * A real remote MCP server for the browser E2E suite and manual checks.
 *
 * It implements the parts the app uses over two transports:
 *   POST /mcp   Streamable HTTP (JSON responses), requires
 *               `Authorization: Bearer test-token`
 *   GET  /sse   legacy HTTP+SSE stream, then POST /messages
 *
 * Tools: echo (returns its text), now (server time), fail (isError: true).
 * Usage: node scripts/fake-mcp.mjs [port]
 *   GET /__log -> JSON log of initialize/tools-list/tool-call requests
 */
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 3211);
const TOKEN = 'Bearer test-token';
let log = [];
const sseStreams = new Map();
let sessionSeq = 0;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version, accept',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-expose-headers': 'mcp-session-id',
};

const TOOLS = [
  {
    name: 'echo',
    description: 'Return the text you send. Use it to check that MCP tools work.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'Text to return' } },
      required: ['text'],
    },
  },
  {
    name: 'now',
    description: 'Return the server time as ISO text.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'fail',
    description: 'Always reports an error.',
    inputSchema: { type: 'object', properties: {} },
  },
];

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', ...CORS });
  res.end(JSON.stringify(body));
}

function sendSse(res, status = 200) {
  res.writeHead(status, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    ...CORS,
  });
}

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function handleRpc(message, transport, sessionId) {
  const method = message.method;
  const id = message.id;
  if (method === 'initialize') {
    log.push({ at: Date.now(), method, transport });
    return rpcResult(id, {
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'fake-mcp', version: '1.0.0' },
    });
  }
  if (method === 'notifications/initialized') {
    log.push({ at: Date.now(), method, transport });
    return null;
  }
  if (method === 'tools/list') {
    log.push({ at: Date.now(), method, transport });
    return rpcResult(id, { tools: TOOLS });
  }
  if (method === 'tools/call') {
    const name = message.params?.name;
    const args = message.params?.arguments ?? {};
    log.push({ at: Date.now(), method, name, args, transport, sessionId });
    if (name === 'echo') {
      return rpcResult(id, {
        content: [{ type: 'text', text: `ECHO: ${String(args.text ?? '')}` }],
      });
    }
    if (name === 'now') {
      return rpcResult(id, { content: [{ type: 'text', text: new Date().toISOString() }] });
    }
    if (name === 'fail') {
      return rpcResult(id, {
        isError: true,
        content: [{ type: 'text', text: 'This tool always fails.' }],
      });
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool ${name}` } };
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method ${method}` } };
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  if (url.pathname === '/__log') {
    send(res, 200, log);
    return;
  }
  if (url.pathname === '/__reset') {
    log = [];
    send(res, 200, { ok: true });
    return;
  }

  if (url.pathname === '/sse' && req.method === 'GET') {
    const sessionId = `sse-${++sessionSeq}`;
    sendSse(res);
    res.write(`event: endpoint\ndata: /messages?session=${sessionId}\n\n`);
    sseStreams.set(sessionId, res);
    log.push({ at: Date.now(), method: 'sse:open', sessionId });
    req.on('close', () => sseStreams.delete(sessionId));
    return;
  }

  if (url.pathname === '/messages' && req.method === 'POST') {
    const sessionId = url.searchParams.get('session') ?? '';
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      let message = {};
      try {
        message = JSON.parse(raw || '{}');
      } catch {
        send(res, 400, { error: 'bad json' });
        return;
      }
      const reply = handleRpc(message, 'sse', sessionId);
      if (reply) {
        const stream = sseStreams.get(sessionId);
        stream?.write(`event: message\ndata: ${JSON.stringify(reply)}\n\n`);
      }
      res.writeHead(202, CORS);
      res.end();
    });
    return;
  }

  if (url.pathname !== '/mcp' || req.method !== 'POST') {
    send(res, 404, { error: 'not found' });
    return;
  }

  if ((req.headers.authorization ?? '') !== TOKEN) {
    res.writeHead(401, { 'content-type': 'application/json', ...CORS });
    res.end(JSON.stringify({ error: 'missing or wrong Authorization header' }));
    return;
  }

  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
  });
  req.on('end', () => {
    let message = {};
    try {
      message = JSON.parse(raw || '{}');
    } catch {
      send(res, 400, { error: 'bad json' });
      return;
    }
    const reply = handleRpc(message, 'http', req.headers['mcp-session-id']);
    if (!reply) {
      res.writeHead(202, CORS);
      res.end();
      return;
    }
    res.writeHead(200, {
      'content-type': 'application/json',
      'mcp-session-id': 'fake-session-1',
      ...CORS,
    });
    res.end(JSON.stringify(reply));
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`fake MCP server on http://127.0.0.1:${port}/mcp (SSE: /sse)`);
});
