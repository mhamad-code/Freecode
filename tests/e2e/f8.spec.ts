import { expect, test, type Page } from '@playwright/test';

/** F8 part 1: skills, instructions, slash commands, compaction, context, usage. */

const FAKE = 'http://127.0.0.1:3210';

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
      pricing: { in: 1, out: 2 },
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

async function entries(request: import('@playwright/test').APIRequestContext) {
  const res = await request.get(`${FAKE}/__log`);
  return (await res.json()) as {
    scenario: string;
    lastUser: string;
    system: string;
    toolMessages: { id: string; content: string }[];
    messageCount: number;
  }[];
}

test.beforeEach(async ({ request }) => {
  await request.post(`${FAKE}/__reset`);
});

test('a skill can be discovered, enabled and actually used by the model', async ({
  page,
  request,
}) => {
  await boot(page);
  await page.goto('/settings/skills');
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const adds = dialog.getByRole('button', { name: 'Add', exact: true });
  const index = await adds.evaluateAll((els) =>
    els.findIndex((el) => el.closest('div.py-3')?.textContent?.startsWith('debugging')),
  );
  expect(index).toBeGreaterThanOrEqual(0);
  await adds.nth(index).click();
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(page.getByText('debugging', { exact: true }).first()).toBeVisible();

  await page.goto('/');
  await page.getByRole('tab', { name: 'Skills', exact: true }).first().click();
  await page.getByRole('button', { name: /^debugging/ }).first().click();
  await send(page, 'use the skill and fix the bug');

  await expect(page.getByText(/SKILL LOADED:/)).toBeVisible();
  const log = await entries(request);
  const first = log[0];
  expect(first.system).toContain('SELECTED SKILL — debugging');
  expect(first.system).toContain('Reproduce first');
  expect(first.toolMessages).toHaveLength(0);
});

test('project instructions reach the model and the template writes AGENTS.md', async ({
  page,
  request,
}) => {
  await boot(page);
  await page.goto('/settings/project');
  await page.getByRole('button', { name: 'Use AGENTS.md template', exact: true }).click();
  await expect(page.getByText('AGENTS.md found')).toBeVisible();
  await page.locator('#global-instructions').fill('Always answer in Arabic.');
  // Let the debounced workspace save reach storage before the reload.
  await page.waitForTimeout(1500);

  await page.goto('/');
  await expect(page.getByRole('textbox').first()).toBeVisible();
  await send(page, 'plain instruction check');
  await expect(page.getByText('Plain answer with context.')).toBeVisible();

  const log = await entries(request);
  expect(log[0].system).toContain('PROJECT INSTRUCTIONS');
  expect(log[0].system).toContain('Vite + React + TypeScript');
  expect(log[0].system).toContain('Always answer in Arabic.');
});

test('slash commands open the context window and compact without deleting messages', async ({
  page,
  request,
}) => {
  await boot(page);
  await send(page, 'plain first');
  await expect(page.getByText('Plain answer with context.')).toBeVisible();
  await send(page, 'plain second');
  await expect(page.getByText('Plain answer with context.')).toHaveCount(2);

  await send(page, '/context');
  await expect(page.getByText('Context window ·')).toBeVisible();
  await expect(page.getByText('Tool schemas')).toBeVisible();

  await send(page, '/compact');
  await expect(page.getByText('Compacted for the model', { exact: true })).toBeVisible();
  // Nothing was deleted from the chat.
  await expect(page.getByText('plain first').first()).toBeVisible();
  await expect(page.getByText('plain second').first()).toBeVisible();

  await send(page, 'plain third');
  await expect(page.getByText('Plain answer with context.')).toHaveCount(3);
  const log = await entries(request);
  const last = log[log.length - 1];
  expect(last.messageCount).toBeLessThanOrEqual(4);
});

test('the usage screen reads the stored request log', async ({ page }) => {
  await boot(page);
  await send(page, 'plain usage');
  await expect(page.getByText('Plain answer with context.')).toBeVisible();

  await page.goto('/settings/usage');
  await expect(page.getByText(/From \d+ stored model requests/)).toBeVisible();
  await expect(page.getByText(/estimated cost/)).toBeVisible();
  await expect(page.getByText('0.0k')).toHaveCount(0);
});
