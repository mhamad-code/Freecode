#!/usr/bin/env node
/**
 * Deterministic OpenAI-compatible server for the browser E2E suite.
 *
 * It is a real HTTP server on purpose: the app talks to it through `fetch`,
 * exactly like a provider, so the whole engine path (SSE parsing, tool calls,
 * permissions, resume) is exercised instead of mocked modules.
 *
 * Scenarios are chosen from the last user message:
 *   - "deny"     : ask for write_file, then answer after the denial
 *   - "reload"   : ask for write_file, then stall so the page can be reloaded
 *   - "stop"     : ask for run_command (a 60s node process)
 *   - "notools"  : reject any request that carries tools (HTTP 400)
 *   - anything   : ask for write_file, then finish with text
 *
 * Usage: node scripts/fake-openai.mjs [port]
 *   GET  /__log    -> every request received (for assertions)
 *   POST /__reset  -> clears the log
 */
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 3210);
/** @type {{ at: number, scenario: string, withTools: boolean, lastUser: string, toolMessages: { id: string, content: string }[], messageCount: number }[]} */
let log = [];
let callSeq = 0;

const scenarioOf = (text) => {
  const lower = text.toLowerCase();
  if (lower.includes('mcp')) return 'mcp';
  if (lower.includes('notools')) return 'notools';
  if (lower.includes('use the skill')) return 'skill';
  if (lower.includes('plain')) return 'plain';
  if (lower.includes('deny')) return 'deny';
  if (lower.includes('reload')) return 'reload';
  if (lower.includes('stop')) return 'stop';
  return 'write';
};

const userText = (content) => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && typeof part.text === 'string' ? part.text : ''))
      .join(' ');
  }
  return '';
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...CORS, ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function sse(res, payloads) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', ...CORS });
  for (const payload of payloads) res.write(`data: ${JSON.stringify(payload)}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

function textReply(res, text) {
  const chunks = String(text).match(/.{1,18}/gs) ?? [String(text)];
  const payloads = chunks.map((chunk) => ({
    choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }],
  }));
  payloads.push({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  payloads.push({ choices: [], usage: { prompt_tokens: 40, completion_tokens: 12, total_tokens: 52 } });
  sse(res, payloads);
}

function toolReply(res, id, name, args) {
  sse(res, [
    {
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [
              { index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
            ],
          },
          finish_reason: null,
        },
      ],
    },
    { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
  ]);
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-api-key',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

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
  if (url.pathname.endsWith('/models')) {
    send(res, 200, { data: [{ id: 'fake-1', object: 'model' }] });
    return;
  }
  if (!url.pathname.endsWith('/chat/completions') || req.method !== 'POST') {
    send(res, 404, { error: { message: 'not found' } });
    return;
  }

  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
  });
  req.on('end', () => {
    let body = {};
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      send(res, 400, { error: { message: 'bad json' } });
      return;
    }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const users = messages.filter((m) => m.role === 'user').map((m) => userText(m.content));
    const lastUser = users[users.length - 1] ?? '';
    const tools = Array.isArray(body.tools) ? body.tools : [];
    const toolMessages = messages
      .filter((m) => m.role === 'tool')
      .map((m) => ({ id: String(m.tool_call_id ?? ''), content: userText(m.content) }));
    const scenario = scenarioOf(lastUser);
    log.push({
      at: Date.now(),
      scenario,
      withTools: tools.length > 0,
      lastUser,
      toolMessages,
      messageCount: messages.length,
      toolNames: tools.map((tool) => tool.function?.name ?? tool.name),
      system: messages.find((m) => m.role === 'system')?.content ?? '',
    });

    // The health probe is a tiny request; it must succeed before the turn.
    if (body.max_tokens === 8) {
      textReply(res, 'OK');
      return;
    }

    if (scenario === 'notools' && tools.length) {
      send(res, 400, { error: { message: 'This model does not support tools or functions.' } });
      return;
    }

    if (scenario === 'plain') {
      textReply(res, 'Plain answer with context.');
      return;
    }

    // A reply-only turn (the app retried without tools).
    if (!tools.length) {
      textReply(res, 'Plain chat reply with no tools.');
      return;
    }

    if (!toolMessages.length) {
      callSeq += 1;
      const id = `call_${callSeq}`;
      if (scenario === 'skill') {
        toolReply(res, id, 'use_skill', { name: 'debugging' });
        return;
      }
      if (scenario === 'mcp') {
        toolReply(res, id, 'mcp__files__echo', { text: 'hello from the fake model' });
        return;
      }
      if (scenario === 'stop') {
        toolReply(res, id, 'run_command', {
          command: 'node -e "setTimeout(()=>require(\'fs\').writeFileSync(\'marker.txt\',\'late\'),4000)"',
        });
        return;
      }
      toolReply(res, id, 'write_file', {
        path: 'notes.txt',
        content: 'hello from the fake model',
      });
      return;
    }

    if (scenario === 'skill') {
      const body = toolMessages[toolMessages.length - 1]?.content ?? '';
      textReply(res, `SKILL LOADED: ${body.slice(0, 60).replace(/\s+/g, ' ')}`);
      return;
    }

    if (toolMessages.some((m) => /denied/i.test(m.content))) {
      textReply(res, 'Denied: the model received the refusal and wrote nothing.');
      return;
    }

    const final = `Finished. The tool reported: ${toolMessages[toolMessages.length - 1]?.content ?? 'nothing'}`;
    if (scenario === 'reload') {
      // Keep the turn open so the test can reload the tab mid-run.
      setTimeout(() => textReply(res, final), 8000);
      return;
    }
    textReply(res, final);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`fake OpenAI server on http://127.0.0.1:${port}/v1`);
});
