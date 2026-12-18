/** 4.5 · G5 retries with fail2/poison (mock) and FR-16 resubmit. */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, uiSubmit, resultsFinal, userCtx, getItem, listItems, waitFinal, sleep } from '../helpers/api';

const FAIL2 = '[[ORDER:90:120]] fail2 where is my order';
const POISON = '[[ORDER:90:120]] poison where is my order';
const PLAIN = '[[ORDER:90:120]] where is it';

test('TC-G5-1 G5 V10 mix in one batch: fail2 → OK/3 · poison → ERROR/3 · plain → OK/1', async ({ page }) => {
  await uiLogin(page, 'staff1');
  const r = await uiSubmit(page, [FAIL2, POISON, PLAIN]);
  expect(r.status).toBe(201);
  const ids = r.body.ids as string[];
  await resultsFinal(page, 3);
  await sleep(5000);
  const ctx = await userCtx('staff1');
  const expected: Array<[string, string, number, number[]]> = [
    [ids[0], 'OK', 3, [500, 500, 200]],
    [ids[1], 'ERROR', 3, [500, 500, 500]],
    [ids[2], 'OK', 1, [200]],
  ];
  for (const [id, status, attempts, codes] of expected) {
    await page.goto(`/items/${id}`);
    await expect(page.getByTestId('item-status')).toHaveText(status);
    await expect(page.getByTestId('attempt-log').getByTestId('attempt-row')).toHaveCount(attempts);
    const it = await getItem(ctx, id);
    expect(it.status).toBe(status);
    expect(it.attempts).toBe(attempts);
    expect((it.attempt_log as Array<{ http_status: number }>).map((a) => a.http_status)).toEqual(codes);
    if (status === 'ERROR') {
      expect(it.original_status).toBe('ERROR');
      expect(it.answer).toBeNull();
    }
    await page.waitForTimeout(600);
  }
  await ctx.dispose();
});

test('TC-G5-2 resubmit urgent ERROR item keeps urgent flag · new batch · own unit only', async ({ page }) => {
  await uiLogin(page, 'staff1');
  const r = await uiSubmit(page, ['[[ORDER:90:120]] poison urgent order'], true);
  expect(r.status).toBe(201);
  const oldId = (r.body.ids as string[])[0];
  const oldBatch = r.body.batch_id;
  await resultsFinal(page, 1);
  const ctx = await userCtx('staff1');
  const old = await getItem(ctx, oldId);
  expect(old.status).toBe('ERROR');
  expect(old.attempts).toBe(3);
  expect(old.urgent).toBe(true);
  await page.goto(`/items/${oldId}`);
  await page.getByTestId('resubmit').click();
  await page.waitForTimeout(1000);
  const items = await waitFinal(ctx, 2, 30_000);
  const fresh = items.find((i) => i.id !== oldId)!;
  expect(fresh, 'new item from resubmit').toBeTruthy();
  expect(fresh.batch_id).not.toBe(oldBatch);
  expect(fresh.item).toBe(1);
  expect(fresh.text).toBe(old.text);
  expect(fresh.urgent).toBe(true);
  expect(fresh.status).toBe('ERROR');
  expect(fresh.attempts).toBe(3);
  expect(items.find((i) => i.id === oldId)!.status).toBe('ERROR');
  const s2 = await userCtx('staff2');
  const forbidden = await s2.post(`/api/items/${oldId}/resubmit`);
  expect(forbidden.status()).toBe(403);
  await s2.dispose();
  expect(await listItems(ctx)).toHaveLength(2);
  await ctx.dispose();
  await page.goto('/results');
  await page.waitForTimeout(1500);
});
