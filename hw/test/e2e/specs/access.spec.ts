/** 4.1 login · 4.9 G12 permissions. */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, uiLogout, uiSubmit, resultsFinal, userCtx, anonCtx, submitApi, waitFinal, showCard, PASSWORD } from '../helpers/api';

const is403OrLogin = async (page: import('@playwright/test').Page, path: string): Promise<void> => {
  const res = await page.goto(path);
  if (/\/login/.test(page.url())) return;
  const txt = await page.locator('body').innerText();
  expect(res?.status() === 403 || /403/.test(txt), `${path} should be 403 or /login (got ${res?.status()} ${page.url()})`).toBe(true);
};

test('TC-LOGIN-1 four accounts log in · wrong password rejected · no-prefix line is OK', async ({ page, context }) => {
  await page.goto('/login');
  await page.getByTestId('login-username').fill('staff1');
  await page.getByTestId('login-password').fill('wrong-pass');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toBeVisible();
  await expect(page.getByTestId('login-error')).not.toBeEmpty();
  await expect(page).toHaveURL(/\/login/);
  expect(await context.cookies()).toHaveLength(0);
  await page.getByTestId('login-password').fill(PASSWORD);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/\/submit/);
  const r = await uiSubmit(page, ['where is my order']);
  expect(r.status).toBe(201);
  await resultsFinal(page, 1);
  await expect(page.getByTestId('result-row')).toHaveAttribute('data-status', 'OK');
  const stamp = page.getByTestId('build-stamp');
  await expect(stamp).toContainText('hw-34b-cy2t4i');
  await expect(stamp).toContainText('mock');
  await expect(stamp).toContainText(/\b[0-9a-f]{7}\b/);
  await expect(stamp).toContainText(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  await uiLogout(page);
  for (const [user, home] of [['staff2', /\/submit/], ['reviewer1', /\/results/], ['admin1', /\/telemetry/]] as const) {
    await uiLogin(page, user);
    await expect(page).toHaveURL(home);
    await expect(page.getByTestId('build-stamp')).toContainText('hw-34b-cy2t4i');
    await uiLogout(page);
  }
  await page.goto('/results');
  await expect(page).toHaveURL(/\/login/);
});

test('TC-G12-1 G12 submitter sees own unit only (incl. SSE) · reviewer sees all', async ({ page, openAs }) => {
  const s1 = await userCtx('staff1');
  const s2 = await userCtx('staff2');
  const u1 = await submitApi(s1, ['[[ORDER:90:120]] u1 only']);
  await submitApi(s2, ['[[ORDER:90:120]] u2 only']);
  const u1Id = (u1.body.ids as string[])[0];
  await waitFinal(await userCtx('reviewer1'), 2);
  await uiLogin(page, 'staff2');
  await page.goto('/results');
  await expect(page.getByTestId('result-row')).toHaveCount(1);
  await expect(page.locator('[data-testid=result-row][data-unit=U1]')).toHaveCount(0);
  await expect(page.locator('[data-testid=result-row][data-unit=U2]')).toHaveCount(1);
  expect((await s2.get(`/api/items/${u1Id}`)).status()).toBe(403);
  const stream = await s2.get(`/api/items/${u1Id}/stream`, { timeout: 5000 });
  expect(stream.status()).toBe(403);
  const sbody = await stream.text();
  expect(sbody).not.toContain('u1 only');
  expect(sbody).not.toContain('snapshot');
  await is403OrLogin(page, `/items/${u1Id}`);
  await expect(page.locator('body')).not.toContainText('u1 only');
  const p1 = await openAs('staff1');
  await p1.goto('/results');
  await expect(p1.getByTestId('result-row')).toHaveCount(1);
  await expect(p1.locator('[data-testid=result-row][data-unit=U1]')).toHaveCount(1);
  const rv = await openAs('reviewer1');
  await rv.goto('/results');
  await expect(rv.getByTestId('result-row')).toHaveCount(2);
  await expect(rv.locator('[data-testid=result-row][data-unit=U1]')).toHaveCount(1);
  await expect(rv.locator('[data-testid=result-row][data-unit=U2]')).toHaveCount(1);
  await rv.waitForTimeout(800);
  await Promise.all([s1.dispose(), s2.dispose()]);
});

test('TC-G12-2 G12 admin sees only /telemetry and no customer text', async ({ page }) => {
  const s1 = await userCtx('staff1');
  await submitApi(s1, ['[[ORDER:90:120]] u1 only']);
  await s1.dispose();
  await uiLogin(page, 'admin1');
  for (const p of ['/submit', '/results', '/report']) await is403OrLogin(page, p);
  const a = await userCtx('admin1');
  const post = (await a.post('/api/batches', { data: { lines: ['helps'] } })).status();
  const get = (await a.get('/api/items')).status();
  await a.dispose();
  expect(post).toBe(403);
  expect(get).toBe(403);
  await page.goto('/telemetry');
  await expect(page.getByTestId('telemetry-pending')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('u1 only');
  await page.waitForTimeout(800);
});

test('TC-G12-3 G12 anonymous · submitter · reviewer cannot exceed their rights', async ({ page }) => {
  for (const p of ['/results', '/submit', '/report', '/telemetry']) {
    await page.goto(p);
    await expect(page, `anonymous ${p}`).toHaveURL(/\/login/);
  }
  const anon = await anonCtx();
  const anonItems = (await anon.get('/api/items')).status();
  await anon.dispose();
  expect(anonItems).toBe(401);
  await uiLogin(page, 'staff1');
  for (const p of ['/telemetry', '/report']) await is403OrLogin(page, p);
  const s1 = await userCtx('staff1');
  const s1Report = (await s1.get('/api/report')).status();
  const s1Tele = (await s1.get('/api/telemetry')).status();
  await s1.dispose();
  expect(s1Report).toBe(403);
  expect(s1Tele).toBe(403);
  await page.goto('/login');
  await uiLogin(page, 'reviewer1');
  await is403OrLogin(page, '/submit');
  await is403OrLogin(page, '/telemetry');
  const rv = await userCtx('reviewer1');
  const rvPost = (await rv.post('/api/batches', { data: { lines: ['helps'] } })).status();
  const rvTele = (await rv.get('/api/telemetry')).status();
  await rv.dispose();
  expect(rvPost).toBe(403);
  expect(rvTele).toBe(403);
  await showCard(page, 'TC-G12-3 · API status codes', [
    ['anonymous GET /api/items', String(anonItems)], ['staff1 GET /api/report', String(s1Report)],
    ['staff1 GET /api/telemetry', String(s1Tele)], ['reviewer1 POST /api/batches', String(rvPost)],
    ['reviewer1 GET /api/telemetry', String(rvTele)],
  ]);
});
