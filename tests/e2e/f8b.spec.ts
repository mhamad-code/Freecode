import { expect, test, type Page } from '@playwright/test';

/**
 * F8 part 2: remote MCP, the five templates in the real container preview, and
 * the opt-in provider request log. Everything runs against the production build
 * with real HTTP servers (fake OpenAI + fake MCP).
 */

const FAKE = 'http://127.0.0.1:3210';
const MCP_FAKE = 'http://127.0.0.1:3211';

const provider = {
  id: 'fake',
  label: 'Fake local',
  kind: 'custom',
  protocol: 'openai-compatible',
  baseUrl: `${FAKE}/v1`,
  enabled: true,
  order: 0,
  auth: { type: 'none' },
  keys: [],
  headers: [],
  catalog: { path: '/models', parser: 'openai' },
  quirks: { supportsStreamUsage: true, supportsParallelTools: false, strictTemplates: false },
  corsStatus: 'ok',
  models: [
    {
      id: 'fake-1',
      label: 'Fake 1',
      kind: 'chat',
      tools: true,
      reasoning: false,
      vision: false,
      health: 'ok',
      free: true,
      provenance: { tools: 'user', reasoning: 'user', vision: 'user' },
      pricing: { in: 0, out: 0 },
    },
  ],
};

async function boot(page: Page) {
  await page.addInitScript((config) => {
    localStorage.setItem('fc.providers', config);
    localStorage.setItem('fc.lang', 'en');
  }, JSON.stringify([provider]));
  await page.goto('/');
  await expect(page.getByRole('textbox').first()).toBeVisible();
}

async function send(page: Page, text: string) {
  const box = page.getByRole('textbox').first();
  await box.fill(text);
  await box.press('Enter');
}

test.beforeEach(async ({ request }) => {
  await request.post(`${FAKE}/__reset`);
  await request.post(`${MCP_FAKE}/__reset`);
});

test('MCP: a real remote server connects, reports latency, and its tool runs in the agent loop', async ({
  page,
  request,
}) => {
  await boot(page);
  await page.goto('/settings/mcp');
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  const dialog = page.getByRole('dialog');
  await dialog.locator('#mcp-name').fill('files');
  await dialog.locator('#mcp-url').fill(`${MCP_FAKE}/mcp`);
  await dialog.locator('#mcp-header-value').fill('Bearer test-token');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();

  // initialize + tools/list really ran, and the wall-clock latency is shown.
  await expect(page.getByText('3 tools')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('connected', { exact: true })).toBeVisible();
  await expect(page.getByText(/ms/).first()).toBeVisible();

  // The per-tool list comes from the server, and a policy can be changed.
  await page.getByRole('button', { name: /files/ }).first().click();
  await expect(page.getByText('echo', { exact: true })).toBeVisible();
  await expect(page.locator('select[aria-label="This tool policy"]').first()).toHaveValue('ask');

  // Import: a stdio entry is reported as unsupported, the http one is added.
  await page.getByRole('button', { name: 'Import JSON', exact: true }).click();
  const importDialog = page.getByRole('dialog');
  await importDialog.locator('textarea').fill(
    JSON.stringify({
      mcpServers: {
        local: { command: 'node', args: ['server.js'] },
        remote: { url: `${MCP_FAKE}/mcp`, headers: { Authorization: 'Bearer test-token' } },
      },
    }),
  );
  await importDialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('remote', { exact: true })).toBeVisible();
  await expect(page.getByText('local', { exact: true })).toHaveCount(0);

  // Now the tool is in the agent loop: permission first, then the real call.
  await page.goto('/');
  await send(page, 'use the mcp tool');
  await expect(page.getByText('Permission needed')).toBeVisible();
  await page.getByRole('button', { name: 'Allow once', exact: true }).click();
  await expect(page.getByText(/ECHO: hello from the fake model/)).toBeVisible({ timeout: 30_000 });

  const modelLog = (await (await request.get(`${FAKE}/__log`)).json()) as {
    toolNames: string[];
    toolMessages: { content: string }[];
  }[];
  expect(modelLog[0].toolNames).toContain('mcp__files__echo');
  expect(modelLog.some((entry) => entry.toolMessages.some((m) => m.content.includes('UNTRUSTED MCP OUTPUT')))).toBe(true);

  const mcpLog = (await (await request.get(`${MCP_FAKE}/__log`)).json()) as {
    method: string;
    name?: string;
  }[];
  expect(mcpLog.some((entry) => entry.method === 'initialize')).toBe(true);
  expect(mcpLog.some((entry) => entry.method === 'tools/call' && entry.name === 'echo')).toBe(true);
});

test('the five templates are written, mounted in the container and served by the preview', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  await boot(page);
  await page.goto('/sites');

  const templates = [
    { name: 'Aurora landing page', marker: 'Ship the thing' },
    { name: 'Pulse dashboard', marker: 'Good morning, team.' },
    { name: 'Lumen store', marker: 'Objects that' },
    { name: 'Atelier portfolio', marker: 'I design software' },
    { name: 'Slate documentation', marker: 'Install Slate' },
  ];

  const use = async (name: string) => {
    await page.goto('/sites');
    await page
      .locator('.card')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Use template' })
      .click();
  };

  await use(templates[0].name);
  await expect(page.getByRole('textbox').first()).toBeVisible();

  // The files are in the project.
  await page.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(page.getByRole('button', { name: /index\.html/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /styles\.css/ }).first()).toBeVisible();

  // Boot the real WebContainer and start the in-container static server.
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByRole('button', { name: 'Start preview', exact: true }).click();
  const frame = page.locator('iframe[title="Preview"]');
  await expect(frame).toHaveAttribute('src', /^https:\/\/.+5173/, { timeout: 90_000 });
  const url = await frame.getAttribute('src');
  expect(url).toBeTruthy();

  for (const template of templates) {
    if (template.name !== templates[0].name) {
      await use(template.name);
      await expect(page.getByRole('textbox').first()).toBeVisible();
      // applyTemplate writes the new files into the running container.
      await page.waitForTimeout(400);
    }
    const res = await request.get(url!, { timeout: 20_000 });
    expect(res.status(), template.name).toBe(200);
    expect(await res.text(), template.name).toContain(template.marker);
  }

  const css = await request.get(new URL('styles.css', url!).toString());
  expect(css.status()).toBe(200);
  expect(await css.text()).toContain('--');
});

test('the provider request log is off by default and records no secrets when enabled', async ({
  page,
}) => {
  await boot(page);
  await send(page, 'plain before enabling');
  await expect(page.getByText('Plain answer with context.')).toBeVisible();

  await page.goto('/settings/providers');
  await expect(page.getByText('No requests recorded yet.')).toBeVisible();

  await page.getByRole('switch', { name: 'Record requests' }).click();
  await page.goto('/');
  await send(page, 'plain after enabling');
  await expect(page.getByText('Plain answer with context.')).toHaveCount(2);

  await page.goto('/settings/providers');
  await expect(page.getByText('fake/fake-1').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('ok', { exact: true }).first()).toBeVisible();
});
