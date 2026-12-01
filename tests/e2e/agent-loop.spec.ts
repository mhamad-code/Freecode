import { expect, test, type Page } from '@playwright/test';

/**
 * F5 agent loop, end to end in a real browser against a real HTTP fake
 * provider. Nothing is mocked inside the app: these tests drive the same
 * fetch/SSE/tool/permission/checkpoint code the product ships.
 */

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
  await page.getByRole('button', { name: 'Send', exact: true }).click();
}

const openPanel = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();

const fileRow = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(name.replace('.', '\\.')) });

async function allowOnce(page: Page) {
  await expect(page.getByText('Permission needed')).toBeVisible();
  await page.getByRole('button', { name: 'Allow once', exact: true }).click();
}

async function logEntries(request: import('@playwright/test').APIRequestContext) {
  const res = await request.get(`${FAKE}/__log`);
  return (await res.json()) as {
    scenario: string;
    withTools: boolean;
    toolMessages: { id: string; content: string }[];
    messageCount: number;
  }[];
}

test.beforeEach(async ({ request }) => {
  await request.post(`${FAKE}/__reset`);
});

test('1. a tool call asks permission, writes the file, and the checkpoint restores it', async ({
  page,
}) => {
  await boot(page);
  await send(page, 'write the notes file');
  await allowOnce(page);

  await expect(page.getByText('Finished. The tool reported: Wrote notes.txt')).toBeVisible();

  await openPanel(page, 'Files');
  await expect(fileRow(page, 'notes.txt').first()).toBeVisible();
  await fileRow(page, 'notes.txt').first().click();
  await expect(page.locator('.cm-content')).toContainText('hello from the fake model');

  // A real checkpoint was captured before the turn.
  const marker = page.getByText('Checkpoint ·', { exact: false });
  await expect(marker).toBeVisible();

  // Restoring the code side undoes the file the turn created.
  await marker.hover();
  await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Restore code only').click();
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(fileRow(page, 'notes.txt')).toHaveCount(0);
});

test('2. a reload offers a resume card and finished tools are not repeated', async ({
  page,
  request,
}) => {
  await boot(page);
  await send(page, 'reload this run please');
  await allowOnce(page);

  // The tool finished; the next model call is in flight.
  await expect(page.getByText('write_file').first()).toBeAttached();
  await expect
    .poll(async () => (await logEntries(request)).length, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(2);
  // Let the profile snapshot (800 ms debounce) include the agent state.
  await page.waitForTimeout(1500);

  await page.reload();
  await expect(page.getByText('This run was interrupted by a reload')).toBeVisible();
  await openPanel(page, 'Files');
  await expect(fileRow(page, 'notes.txt').first()).toBeVisible();

  await page.getByRole('button', { name: 'Resume run', exact: true }).click();
  await expect(page.getByText('Finished. The tool reported: Wrote notes.txt')).toBeVisible();

  // The finished tool was replayed, not executed again.
  await expect(page.getByText('write_file')).toHaveCount(1);
  const entries = await logEntries(request);
  for (const entry of entries) {
    const ids = entry.toolMessages.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  }
});

test('3. a denied permission reaches the model, which does not write', async ({
  page,
  request,
}) => {
  await boot(page);
  await send(page, 'deny the write');
  await expect(page.getByText('Permission needed')).toBeVisible();
  await page.getByRole('button', { name: 'Deny', exact: true }).click();

  await expect(
    page.getByText('Denied: the model received the refusal and wrote nothing.'),
  ).toBeVisible();
  await openPanel(page, 'Files');
  await expect(fileRow(page, 'notes.txt')).toHaveCount(0);

  const entries = await logEntries(request);
  const last = entries[entries.length - 1];
  expect(last.toolMessages.length).toBe(1);
  expect(last.toolMessages[0].content).toContain('User denied this action');
});

test('4. the stop button stops a running command', async ({ page }) => {
  await boot(page);

  // The command needs the sandboxed runtime: open the terminal to boot it,
  // then come back to the chat (the composer is not rendered in the code view).
  await openPanel(page, 'Terminal');
  await expect(page.locator('.xterm-rows')).toContainText('project', { timeout: 90_000 });
  await page.locator('button').filter({ hasText: /^Chat$/ }).first().click();

  await send(page, 'stop the long command');
  await allowOnce(page);

  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByText(/Stopped/).first()).toBeVisible();

  // The command would write marker.txt after 4 s. Ask the container itself
  // (the Files list is the store, so a container file would never show there).
  await page.waitForTimeout(6000);
  await openPanel(page, 'Terminal');
  if (!(await page.locator('.xterm-screen').isVisible())) await openPanel(page, 'Terminal');
  await page.locator('.xterm-screen').click();
  await page.keyboard.type(
    `node -e "console.log(require('fs').existsSync('marker.txt'))"`,
  );
  await page.keyboard.press('Enter');
  await expect(page.locator('.xterm-rows')).toContainText('false', { timeout: 20_000 });
});

test('5. a model without tool support becomes a plain text chat', async ({ page }) => {
  await boot(page);
  await send(page, 'notools please');

  await expect(page.getByText('Plain chat reply with no tools.')).toBeVisible();
  await expect(page.getByText('Permission needed')).toHaveCount(0);
  await expect(page.getByText(/This model has no tools/)).toBeVisible();
});
