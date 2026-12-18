/** 4.6 · G6 capacity 200 / 429 / Retry-After (dispatcher paused). */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, uiSubmit, setPaused, userCtx, submitApi, fillQueue, telemetry, listItems, lines, sleep } from '../helpers/api';
import { expectNoSubmitError } from '../helpers/api';

const Q = (n: number, tag = 'extra') => lines(n, (i) => `[[ORDER:90:120]] ${tag} ${i}`);

test('TC-G6-1 G6 P+n = 199 and 200 are accepted', async ({ page, openAs }) => {
  await setPaused(true);
  const ctx = await userCtx('staff1');
  await fillQueue(ctx, 180);
  await uiLogin(page, 'staff1');
  const a = await uiSubmit(page, Q(19));
  expect(a.status).toBe(201);
  expect(a.body.items).toBe(19);
  await expectNoSubmitError(page);
  const admin = await openAs('admin1');
  await admin.goto('/telemetry');
  await expect(admin.getByTestId('telemetry-pending')).toHaveText('199');
  const b = await uiSubmit(page, Q(1, 'last'));
  expect(b.status).toBe(201);
  expect(b.body.items).toBe(1);
  await admin.reload();
  await expect(admin.getByTestId('telemetry-pending')).toHaveText('200');
  await admin.waitForTimeout(800);
  await ctx.dispose();
});

test('TC-G6-2 G6 P=200 counting PROCESSING and both units → 429 Retry-After 60 · urgent accepted', async ({ page, openAs }) => {
  test.setTimeout(150_000);
  await setPaused(true);
  const s2 = await userCtx('staff2');
  const long = await submitApi(s2, lines(8, (i) => `[[ORDER:90:2000]] long ${i}`));
  expect(long.status).toBe(201);
  await setPaused(false);
  const rv = await userCtx('reviewer1');
  await expect.poll(async () => (await listItems(rv)).filter((i) => i.status === 'PROCESSING').length, { timeout: 10_000 }).toBe(8);
  await setPaused(true);
  const t0 = Date.now();
  const s1 = await userCtx('staff1');
  await fillQueue(s1, 192);
  const items = await listItems(rv);
  expect(items.filter((i) => i.status === 'PROCESSING' && i.unit === 'U2')).toHaveLength(8);
  expect(items.filter((i) => i.status === 'QUEUED' && i.unit === 'U1')).toHaveLength(192);
  expect((await telemetry()).pending).toBe(200);
  await uiLogin(page, 'staff1');
  const ui = await uiSubmit(page, Q(1));
  expect(ui.status).toBe(429);
  await expect(page.getByTestId('submit-error')).toContainText('คิวเต็ม');
  await expect(page.getByTestId('submit-error')).toContainText(/1 นาที|60/);
  const api = await submitApi(s1, Q(1));
  expect(api.status).toBe(429);
  expect(api.headers['retry-after']).toBe('60');
  expect(api.body.code).toBe('queue_full');
  const urg = await uiSubmit(page, lines(5, (i) => `[[REFUND:90:120]] urgent ${i}`), true);
  expect(urg.status).toBe(201);
  expect(urg.body.items).toBe(5);
  expect(Date.now() - t0, 'steps done while LONG items still streaming').toBeLessThan(18_000);
  expect((await telemetry()).pending).toBe(200);
  const admin = await openAs('admin1');
  await admin.goto('/telemetry');
  await expect(admin.getByTestId('telemetry-pending')).toHaveText('200');
  await admin.waitForTimeout(800);
  await Promise.all([s1.dispose(), s2.dispose(), rv.dispose()]);
});

test('TC-G6-3 G6 urgent batch accepted when queue is full (QUEUED only) and not counted', async ({ page }) => {
  await setPaused(true);
  const ctx = await userCtx('staff1');
  await fillQueue(ctx, 200);
  await uiLogin(page, 'staff1');
  const n = await uiSubmit(page, Q(1));
  expect(n.status).toBe(429);
  await expect(page.getByTestId('submit-error')).toContainText('คิวเต็ม');
  const u = await uiSubmit(page, lines(5, (i) => `[[REFUND:90:120]] urgent ${i}`), true);
  expect(u.status).toBe(201);
  expect(u.body.items).toBe(5);
  expect((await telemetry()).pending).toBe(200);
  await page.goto('/results');
  await expect(page.getByTestId('result-row')).toHaveCount(205);
  await expect(page.locator('[data-testid=result-row][data-urgent=true]')).toHaveCount(5);
  await page.waitForTimeout(800);
  await ctx.dispose();
});

test('TC-G6-4 G6 Retry-After formula at rounding edges (201 · 208 · 209 · 230)', async ({ page }) => {
  await setPaused(true);
  const ctx = await userCtx('staff1');
  await fillQueue(ctx, 200);
  const got: Array<[string, string]> = [];
  for (const [n, ra] of [[1, '60'], [8, '60'], [9, '120'], [30, '240']] as Array<[number, string]>) {
    const r = await submitApi(ctx, Q(n));
    got.push([`n=${n} (P+n=${200 + n})`, `HTTP ${r.status} · Retry-After: ${r.headers['retry-after']}`]);
    expect(r.status, `n=${n}`).toBe(429);
    expect(r.headers['retry-after'], `Retry-After for n=${n}`).toBe(ra);
  }
  expect(await listItems(ctx)).toHaveLength(200);
  await ctx.dispose();
  const { showCard } = await import('../helpers/api');
  await showCard(page, 'TC-G6-4 · POST /api/batches at P = 200', got);
  await sleep(500);
});
