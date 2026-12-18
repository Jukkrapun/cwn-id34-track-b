/** 4.7 · G8 overrides by the reviewer. */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, userCtx, submitApi, waitFinal, rowById, overrideViaUi, setPaused, getItem, showCard } from '../helpers/api';

async function seedWarn(): Promise<string> {
  const ctx = await userCtx('staff1');
  const r = await submitApi(ctx, ['[[ORDER:59:120]] where is it']);
  expect(r.status).toBe(201);
  const items = await waitFinal(ctx, 1);
  expect(items[0].status).toBe('WARN');
  await ctx.dispose();
  return (r.body.ids as string[])[0];
}

test('TC-G8-1 G8 reason of 9 characters (also with outer spaces) is rejected', async ({ page }) => {
  const id = await seedWarn();
  await uiLogin(page, 'reviewer1');
  await page.goto('/results');
  for (const reason of ['too short', '   too short   ']) {
    await overrideViaUi(page, id, 'OK', reason);
    await expect(page.getByTestId('override-error')).toBeVisible();
    await expect(page.getByTestId('override-error')).not.toBeEmpty();
    await page.keyboard.press('Escape');
    await page.goto('/results');
    await expect(rowById(page, id)).toHaveAttribute('data-status', 'WARN');
  }
  await page.goto(`/items/${id}`);
  await expect(page.getByTestId('override-history-empty')).toBeVisible();
  await page.waitForTimeout(800);
});

test('TC-G8-2 G8 reason of 10 characters accepted · original label and history kept', async ({ page }) => {
  const id = await seedWarn();
  await uiLogin(page, 'reviewer1');
  await page.goto('/results');
  await overrideViaUi(page, id, 'OK', 'wrong cat!');
  await expect(page.getByTestId('override-reason')).toBeHidden();
  await expect(rowById(page, id)).toHaveAttribute('data-status', 'OK');
  await expect(rowById(page, id)).toHaveAttribute('data-original-status', 'WARN');
  await page.goto(`/items/${id}`);
  const hist = page.getByTestId('override-history-row');
  await expect(hist).toHaveCount(1);
  await expect(hist).toContainText('WARN');
  await expect(hist).toContainText('OK');
  await expect(hist).toContainText('reviewer1');
  await expect(hist).toContainText('wrong cat!');
  await expect(hist).toContainText(/\d{4}-\d{2}-\d{2}/);
  await page.waitForTimeout(800);
});

test('TC-G8-3 G8 reason of 11 characters (English and Thai) accepted', async ({ page }) => {
  const idWarn = await seedWarn();
  const ctx = await userCtx('staff1');
  const r = await submitApi(ctx, ['[[ORDER:90:120]] where is it']);
  const idOk = (r.body.ids as string[])[0];
  await waitFinal(ctx, 2);
  await ctx.dispose();
  await uiLogin(page, 'reviewer1');
  await page.goto('/results');
  await expect(rowById(page, idOk)).toHaveAttribute('data-status', 'OK');
  await overrideViaUi(page, idWarn, 'OK', 'wrong cat!!');
  await expect(page.getByTestId('override-reason')).toBeHidden();
  await expect(rowById(page, idWarn)).toHaveAttribute('data-status', 'OK');
  await expect(rowById(page, idWarn)).toHaveAttribute('data-original-status', 'WARN');
  await overrideViaUi(page, idOk, 'WARN', 'หมวดผิดครับ');
  await expect(page.getByTestId('override-reason')).toBeHidden();
  await expect(rowById(page, idOk)).toHaveAttribute('data-status', 'WARN');
  await expect(rowById(page, idOk)).toHaveAttribute('data-original-status', 'OK');
  await page.goto(`/items/${idOk}`);
  await expect(page.getByTestId('override-history-row')).toHaveCount(1);
  await expect(page.getByTestId('override-history-row')).toContainText('หมวดผิดครับ');
  await page.waitForTimeout(800);
});

test('TC-G8-4 G8 roles and non-overridable statuses', async ({ page }) => {
  const s1 = await userCtx('staff1');
  const r = await submitApi(s1, ['[[ORDER:90:120]] poison where is my order', '[[ORDER:59:120]] where is it']);
  const [idErr, idWarn] = r.body.ids as string[];
  await waitFinal(s1, 2, 30_000);
  await setPaused(true);
  const q = await submitApi(s1, ['[[ORDER:90:120]] queued x']);
  const idQueued = (q.body.ids as string[])[0];
  await uiLogin(page, 'staff1');
  await page.goto('/results');
  await expect(page.getByTestId('result-row')).toHaveCount(3);
  await expect(page.getByTestId('override-open')).toHaveCount(0);
  const body = { status: 'OK', reason: 'wrong cat!!' };
  const a1 = await userCtx('admin1');
  const rv = await userCtx('reviewer1');
  const results: Array<[string, number, number]> = [
    ['staff1 → WARN', (await s1.post(`/api/items/${idWarn}/override`, { data: body })).status(), 403],
    ['admin1 → WARN', (await a1.post(`/api/items/${idWarn}/override`, { data: body })).status(), 403],
    ['reviewer1 → QUEUED', (await rv.post(`/api/items/${idQueued}/override`, { data: body })).status(), 409],
    ['reviewer1 → ERROR item', (await rv.post(`/api/items/${idErr}/override`, { data: body })).status(), 409],
    ['reviewer1 → status ERROR', (await rv.post(`/api/items/${idWarn}/override`, { data: { status: 'ERROR', reason: 'wrong cat!!' } })).status(), 400],
  ];
  await showCard(page, 'TC-G8-4 · POST /api/items/<id>/override', results.map(([k, got, exp]) => [k, `HTTP ${got} (expected ${exp})`]));
  for (const [k, got, exp] of results) expect(got, k).toBe(exp);
  expect((await getItem(rv, idErr)).status).toBe('ERROR');
  expect((await getItem(rv, idWarn)).status).toBe('WARN');
  expect((await getItem(rv, idWarn)).overrides).toHaveLength(0);
  expect((await getItem(rv, idErr)).overrides).toHaveLength(0);
  await Promise.all([s1.dispose(), a1.dispose(), rv.dispose()]);
});
