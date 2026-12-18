/** 4.8 · G9 normal rate · G10 red threshold · G11 CSV. */
import fs from 'node:fs';
import { test, expect } from '../helpers/fixtures';
import { uiLogin, userCtx, seed, waitFinal, lines, pad, avoidMidnight, bangkokDate, previousBangkokDate, overrideViaUi, listItems, submitApi, type Item } from '../helpers/api';

const OK = (n: number, t = 'ok') => lines(n, (i) => `[[ORDER:90:120]] ${t} ${pad(i, 3)}`);
const WARN = (n: number) => lines(n, (i) => `[[ORDER:59:120]] warn ${pad(i, 3)}`);
const ALERT = (n: number) => lines(n, (i) => `[[REFUND:90:120]] alert ${pad(i, 3)}`);

async function seedFor(user: 'staff1' | 'staff2', ls: string[]): Promise<void> {
  const ctx = await userCtx(user);
  await seed(ctx, ls);
  await ctx.dispose();
}

async function allFinalSameDay(total: number, timeoutMs = 120_000): Promise<Item[]> {
  const rv = await userCtx('reviewer1');
  const items = await waitFinal(rv, total, timeoutMs);
  await rv.dispose();
  const days = new Set(items.map((i) => bangkokDate(new Date(i.received_at))));
  expect(days.size, 'all items on one Bangkok day').toBe(1);
  return items;
}

async function reportRow(page: import('@playwright/test').Page, unit: string) {
  return page.locator(`[data-testid=report-row][data-unit=${unit}]`);
}

async function expectRow(page: import('@playwright/test').Page, unit: string, attrs: Record<string, string>): Promise<void> {
  const row = await reportRow(page, unit);
  for (const [k, v] of Object.entries(attrs)) await expect(row, `${unit} ${k}`).toHaveAttribute(k, v);
}

test('TC-G9-1 G9 rate 60.0 excludes INVALID · G10 equal is not red', async ({ page }) => {
  await avoidMidnight();
  await seedFor('staff1', [...OK(3), ...WARN(2), 'help', 'help']);
  await allFinalSameDay(7);
  await uiLogin(page, 'reviewer1');
  await page.goto('/report');
  await expect(page.getByTestId('report-date')).toHaveValue(bangkokDate());
  await expectRow(page, 'U1', { 'data-ok-rate': '60.0', 'data-alert': 'none', 'data-total': '7', 'data-n-ok': '3', 'data-n-warn': '2', 'data-n-alert': '0', 'data-n-invalid': '2', 'data-n-error': '0' });
  await expectRow(page, 'U2', { 'data-ok-rate': 'NA', 'data-alert': 'none', 'data-total': '0' });
  await page.waitForTimeout(1000);
});

test('TC-G9-2 G9 uses status after override', async ({ page }) => {
  await avoidMidnight();
  await seedFor('staff1', [...OK(3), ...WARN(2), 'help', 'help']);
  const items = await allFinalSameDay(7);
  const ok1 = items.find((i) => i.text.endsWith('ok 001'))!;
  await uiLogin(page, 'reviewer1');
  await page.goto('/results');
  await overrideViaUi(page, ok1.id, 'WARN', 'wrong cat!');
  await expect(page.getByTestId('override-reason')).toBeHidden();
  await page.goto('/report');
  await expectRow(page, 'U1', { 'data-n-ok': '2', 'data-n-warn': '3', 'data-total': '7', 'data-ok-rate': '40.0', 'data-alert': 'red' });
  await page.waitForTimeout(1000);
});

test('TC-G9-3 G9 round half up per unit (6.25 → 6.3 · 66.67 → 66.7)', async ({ page }) => {
  await avoidMidnight();
  await seedFor('staff1', [...OK(1), ...WARN(15)]);
  await seedFor('staff2', [...OK(2), ...ALERT(1)]);
  await allFinalSameDay(19);
  await uiLogin(page, 'reviewer1');
  await page.goto('/report');
  await expectRow(page, 'U1', { 'data-ok-rate': '6.3', 'data-alert': 'red', 'data-total': '16' });
  await expectRow(page, 'U2', { 'data-ok-rate': '66.7', 'data-alert': 'none', 'data-n-alert': '1', 'data-total': '3' });
  await page.waitForTimeout(1000);
});

test('TC-G10-1 G10 59.9 is red · 60.1 is not red', async ({ page }) => {
  test.setTimeout(240_000);
  await avoidMidnight();
  await seedFor('staff1', [...OK(88), ...WARN(59)]);
  await seedFor('staff2', [...OK(89), ...WARN(59)]);
  await allFinalSameDay(295, 200_000);
  await uiLogin(page, 'reviewer1');
  await page.goto('/report');
  await expectRow(page, 'U1', { 'data-ok-rate': '59.9', 'data-alert': 'red', 'data-total': '147' });
  await expectRow(page, 'U2', { 'data-ok-rate': '60.1', 'data-alert': 'none', 'data-total': '148' });
  await page.waitForTimeout(1000);
});

test('TC-G10-2 G10 colour after rounding: 59.95 → 60.0 not red', async ({ page }) => {
  test.setTimeout(300_000);
  await avoidMidnight();
  await seedFor('staff1', [...OK(241), ...WARN(161)]);
  await allFinalSameDay(402, 260_000);
  await uiLogin(page, 'reviewer1');
  await page.goto('/report');
  await expectRow(page, 'U1', { 'data-ok-rate': '60.0', 'data-alert': 'none', 'data-total': '402' });
  await page.waitForTimeout(1000);
});

test('TC-G11-1 G11 CSV columns and values match report-row · NA · selected date used', async ({ page }) => {
  await avoidMidnight();
  await seedFor('staff1', [...OK(3), ...WARN(2), 'help', 'help']);
  const s2 = await userCtx('staff2');
  expect((await submitApi(s2, ['help', 'help', 'help', '[[ORDER:90:120]] poison order'])).status).toBe(201);
  await s2.dispose();
  await allFinalSameDay(11, 60_000);
  const today = bangkokDate();
  const prev = previousBangkokDate();
  await uiLogin(page, 'reviewer1');
  await page.goto('/report');
  await expectRow(page, 'U2', { 'data-total': '4', 'data-n-invalid': '3', 'data-n-error': '1', 'data-ok-rate': 'NA', 'data-alert': 'none' });
  const readCsv = async (): Promise<{ name: string; lines: string[] }> => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('report-export-csv').click()]);
    const p = await dl.path();
    return { name: dl.suggestedFilename(), lines: fs.readFileSync(p!, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean) };
  };
  const csv = await readCsv();
  expect(csv.name).toBe(`report-${today}.csv`);
  expect(csv.lines[0]).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate');
  expect(csv.lines.slice(1).sort()).toEqual([`${today},U1,7,3,2,0,2,0,60.0`, `${today},U2,4,0,0,0,3,1,NA`]);
  for (const line of csv.lines.slice(1)) {
    const [date, unit, total, ok, warn, alert, invalid, error, rate] = line.split(',');
    expect(date).toBe(await page.getByTestId('report-date').inputValue());
    await expectRow(page, unit, { 'data-total': total, 'data-n-ok': ok, 'data-n-warn': warn, 'data-n-alert': alert, 'data-n-invalid': invalid, 'data-n-error': error, 'data-ok-rate': rate });
  }
  await page.getByTestId('report-date').fill(prev);
  await expect(page.locator('[data-testid=report-row][data-unit=U1]')).toHaveAttribute('data-total', '0');
  await expectRow(page, 'U1', { 'data-total': '0', 'data-ok-rate': 'NA', 'data-alert': 'none' });
  await expectRow(page, 'U2', { 'data-total': '0', 'data-ok-rate': 'NA', 'data-alert': 'none' });
  const csvPrev = await readCsv();
  expect(csvPrev.name).toBe(`report-${prev}.csv`);
  expect(csvPrev.lines.slice(1).sort()).toEqual([`${prev},U1,0,0,0,0,0,0,NA`, `${prev},U2,0,0,0,0,0,0,NA`]);
  await page.getByTestId('report-date').fill(today);
  await expectRow(page, 'U1', { 'data-total': '7', 'data-ok-rate': '60.0' });
  await page.waitForTimeout(800);
  const rv = await userCtx('reviewer1');
  expect(await listItems(rv)).toHaveLength(11);
  await rv.dispose();
});
