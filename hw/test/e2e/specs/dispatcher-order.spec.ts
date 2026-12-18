/** 4.4 · G4 urgent-first with at most 4 urgent in a row while normal items wait. */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, uiSubmit, setPaused, userCtx, waitFinal, lines, pad } from '../helpers/api';

type Spec = [string, number, boolean]; // label prefix, count, urgent

async function runOrder(page: import('@playwright/test').Page, batches: Spec[]): Promise<string[]> {
  await setPaused(true);
  await uiLogin(page, 'staff1');
  let total = 0;
  for (const [label, n, urgent] of batches) {
    const r = await uiSubmit(page, lines(n, (i) => `[[ORDER:90:120]] ${label}${label.startsWith('normal') ? pad(i) : i}`), urgent);
    expect(r.status).toBe(201);
    total += n;
  }
  await setPaused(false);
  const ctx = await userCtx('staff1');
  const items = await waitFinal(ctx, total);
  await ctx.dispose();
  await page.goto('/results');
  await page.waitForTimeout(1500);
  return items
    .slice()
    .sort((a, b) => Number(a.seq) - Number(b.seq))
    .map((i) => i.text.replace('[[ORDER:90:120]] ', ''));
}

test('TC-G4-1 G4 no more than 4 urgent in a row while normal waits (V9)', async ({ page }) => {
  const seq = await runOrder(page, [['normal ', 10, false], ['urgent A', 5, true], ['urgent B', 5, true]]);
  expect(seq).toEqual([
    'urgent A1', 'urgent A2', 'urgent A3', 'urgent A4', 'normal 01',
    'urgent A5', 'urgent B1', 'urgent B2', 'urgent B3', 'normal 02',
    'urgent B4', 'urgent B5',
    'normal 03', 'normal 04', 'normal 05', 'normal 06', 'normal 07', 'normal 08', 'normal 09', 'normal 10',
  ]);
});

test('TC-G4-2 G4 no normal waiting → urgent unlimited in a row', async ({ page }) => {
  const seq = await runOrder(page, [['urgent A', 5, true], ['urgent B', 5, true]]);
  expect(seq).toEqual(['urgent A1', 'urgent A2', 'urgent A3', 'urgent A4', 'urgent A5', 'urgent B1', 'urgent B2', 'urgent B3', 'urgent B4', 'urgent B5']);
});

test('TC-G4-3 G4 three urgent in a row (below line)', async ({ page }) => {
  const seq = await runOrder(page, [['normal ', 2, false], ['urgent A', 3, true]]);
  expect(seq).toEqual(['urgent A1', 'urgent A2', 'urgent A3', 'normal 01', 'normal 02']);
});

test('TC-G4-4 G4 exactly four urgent then fifth waits for one normal', async ({ page }) => {
  const seq = await runOrder(page, [['normal ', 2, false], ['urgent A', 5, true]]);
  expect(seq).toEqual(['urgent A1', 'urgent A2', 'urgent A3', 'urgent A4', 'normal 01', 'urgent A5', 'normal 02']);
});
