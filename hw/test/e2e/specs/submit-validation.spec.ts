/** 4.3 · G1 batch size · G2 item length · G3 urgent batch size. */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, uiSubmit, uiSubmitRaw, userCtx, submitApi, listItems, setPaused, rows, resultsFinal, rowData, lines, pad } from '../helpers/api';
import { expectNoSubmitError } from '../helpers/api';

const order = (n: number) => lines(n, (i) => `[[ORDER:90:120]] order number ${pad(i)}`);
const urgentRefund = (n: number) => lines(n, (i) => `[[REFUND:90:120]] urgent refund ${i}`);

async function expectNoRows(page: import('@playwright/test').Page): Promise<void> {
  const ctx = await userCtx('staff1');
  expect(await listItems(ctx)).toHaveLength(0);
  await ctx.dispose();
  await page.goto('/results');
  await expect(rows(page)).toHaveCount(0);
}

test('TC-G1-1 G1 empty batch (0) and 31 items are rejected', async ({ page }) => {
  await uiLogin(page, 'staff1');
  await page.goto('/submit');
  await page.getByTestId('submit-text').fill('');
  await page.getByTestId('submit-send').click();
  await expect(page.getByTestId('submit-error')).not.toBeEmpty();
  const ctx = await userCtx('staff1');
  const empty = await submitApi(ctx, []);
  expect(empty.status).toBe(400);
  expect(empty.body.rule).toBe('G1');
  const r31 = await uiSubmit(page, order(31));
  expect(r31.status).toBe(400);
  await expect(page.getByTestId('submit-error')).toContainText('30');
  const api31 = await submitApi(ctx, order(31));
  expect(api31.status).toBe(400);
  expect(api31.body.rule).toBe('G1');
  await ctx.dispose();
  await expectNoRows(page);
});

test('TC-G1-2 G1 29 and 30 items are accepted', async ({ page }) => {
  await setPaused(true);
  await uiLogin(page, 'staff1');
  const a = await uiSubmit(page, order(29));
  expect(a.status).toBe(201);
  expect(a.body.items).toBe(29);
  await expectNoSubmitError(page);
  const b = await uiSubmit(page, order(30));
  expect(b.status).toBe(201);
  expect(b.body.items).toBe(30);
  await page.goto('/results');
  await expect(rows(page)).toHaveCount(59);
  const data = await rowData(page);
  expect(data.every((r) => r.status === 'QUEUED' && r.unit === 'U1')).toBe(true);
  const items = data.map((r) => Number(r.item)).sort((x, y) => x - y);
  expect(Math.max(...items)).toBe(30);
  expect(items.filter((n) => n === 1)).toHaveLength(2);
  await page.waitForTimeout(800);
});

test('TC-G2-1 G2 lengths 1 · 2 · 499 · 500 are accepted (prefix not counted)', async ({ page }) => {
  await uiLogin(page, 'staff1');
  const steps: Array<[string[], number]> = [
    [['[[ORDER:90:120]] ' + 'a'.repeat(499), '[[ORDER:90:120]] where is it'], 2],
    [['[[ORDER:90:120]] ' + 'a'.repeat(500), '[[ORDER:90:120]] where is it'], 2],
    [['a'.repeat(500)], 1],
    [['a', 'ab'], 2],
  ];
  for (const [ls, n] of steps) {
    const r = await uiSubmit(page, ls);
    expect(r.status, `submit ${ls.map((l) => l.length).join('/')}`).toBe(201);
    expect(r.body.items).toBe(n);
  }
  await resultsFinal(page, 7);
  const ctx = await userCtx('staff1');
  const items = await listItems(ctx);
  await ctx.dispose();
  for (const it of items) {
    const expected = it.text === 'a' || it.text === 'ab' ? 'INVALID' : 'OK';
    expect(it.status, `status of ${it.text.slice(0, 30)}…`).toBe(expected);
  }
  await page.waitForTimeout(800);
});

test('TC-G2-2 G2 501 characters reject the whole batch', async ({ page }) => {
  await uiLogin(page, 'staff1');
  const r = await uiSubmit(page, ['[[ORDER:90:120]] ' + 'a'.repeat(501), '[[ORDER:90:120]] where is it']);
  expect(r.status).toBe(400);
  await expect(page.getByTestId('submit-error')).toContainText('500');
  const ctx = await userCtx('staff1');
  const api = await submitApi(ctx, ['a'.repeat(501)]);
  expect(api.status).toBe(400);
  expect(api.body.rule).toBe('G2');
  await ctx.dispose();
  await expectNoRows(page);
});

test('TC-G2-3 G2 zero-length lines rejected · trailing newline ignored', async ({ page }) => {
  await uiLogin(page, 'staff1');
  for (const raw of ['where is it\n\nhelps', 'where is it\n     \nhelps', '[[ORDER:90:120]] ']) {
    const r = await uiSubmitRaw(page, raw);
    if (r) expect(r.status, JSON.stringify(raw)).toBe(400);
    await expect(page.getByTestId('submit-error')).not.toBeEmpty();
  }
  await expectNoRows(page);
  const ok = await uiSubmitRaw(page, 'where is it\nhelps\n');
  expect(ok?.status).toBe(201);
  expect(ok?.body.items).toBe(2);
  await page.goto('/results');
  await expect(rows(page)).toHaveCount(2);
  await page.waitForTimeout(800);
});

test('TC-G2-4 G2 counts Unicode code points (Thai · emoji)', async ({ page }) => {
  await uiLogin(page, 'staff1');
  const th = 'ก่'.repeat(250);
  const em = '👍🏽'.repeat(250);
  const cases: Array<[string, number]> = [[th, 201], [th + 'x', 400], [em, 201], [em + 'a', 400]];
  for (const [line, code] of cases) {
    const r = await uiSubmit(page, [line]);
    expect(r.status, `${[...line].length} code points`).toBe(code);
    if (code === 400) await expect(page.getByTestId('submit-error')).not.toBeEmpty();
  }
  await page.goto('/results');
  await expect(rows(page)).toHaveCount(2);
  await page.waitForTimeout(800);
});

test('TC-G3-1 G3 urgent batch of 4 is accepted', async ({ page }) => {
  await setPaused(true);
  await uiLogin(page, 'staff1');
  const r = await uiSubmit(page, urgentRefund(4), true);
  expect(r.status).toBe(201);
  expect(r.body.items).toBe(4);
  await page.goto('/results');
  await expect(rows(page)).toHaveCount(4);
  expect((await rowData(page)).every((x) => x.urgent === 'true')).toBe(true);
  await page.waitForTimeout(800);
});

test('TC-G3-2 G3 urgent batch of 5 is accepted', async ({ page }) => {
  await setPaused(true);
  await uiLogin(page, 'staff1');
  const r = await uiSubmit(page, urgentRefund(5), true);
  expect(r.status).toBe(201);
  expect(r.body.items).toBe(5);
  await page.goto('/results');
  await expect(rows(page)).toHaveCount(5);
  expect((await rowData(page)).every((x) => x.urgent === 'true')).toBe(true);
  await page.waitForTimeout(800);
});

test('TC-G3-3 G3 urgent batch of 6 rejected · same 6 as normal accepted', async ({ page }) => {
  await setPaused(true);
  await uiLogin(page, 'staff1');
  const r = await uiSubmit(page, urgentRefund(6), true);
  expect(r.status).toBe(400);
  await expect(page.getByTestId('submit-error')).toContainText('5');
  const ctx = await userCtx('staff1');
  const api = await submitApi(ctx, urgentRefund(6), true);
  expect(api.status).toBe(400);
  expect(api.body.rule).toBe('G3');
  await ctx.dispose();
  const n = await uiSubmit(page, urgentRefund(6), false);
  expect(n.status).toBe(201);
  expect(n.body.items).toBe(6);
  await page.goto('/results');
  await expect(rows(page)).toHaveCount(6);
  expect((await rowData(page)).every((x) => x.urgent === 'false')).toBe(true);
  await page.waitForTimeout(800);
});
