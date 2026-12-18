/** TC-UI-1 · 300 rows on one page, newest first, status filter (FR-24). */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, userCtx, seed, waitFinal, lines, pad } from '../helpers/api';

test('TC-UI-1 results page shows 300 rows newest first and filters by status', async ({ page }) => {
  test.setTimeout(240_000);
  const ctx = await userCtx('staff1');
  for (let b = 1; b <= 10; b++) {
    const bb = pad(b);
    const ls = lines(30, (i) => (i <= 5 ? `[[REFUND:90:120]] row ${bb}-${pad(i)}` : i <= 10 ? `[[ORDER:59:120]] row ${bb}-${pad(i)}` : `[[ORDER:90:120]] row ${bb}-${pad(i)}`));
    await seed(ctx, ls);
  }
  await waitFinal(ctx, 300, 200_000);
  await ctx.dispose();
  await uiLogin(page, 'staff1');
  await page.goto('/results');
  const rowsL = page.getByTestId('result-row');
  await expect(rowsL).toHaveCount(300);
  await expect(rowsL.first()).toContainText('row 10-');
  await expect(page.getByRole('link', { name: /next|ถัดไป|หน้า 2/i })).toHaveCount(0);
  // FR-24: a status filter (ALERT · WARN · all) must exist on /results
  const filter = page.locator('main select, [data-testid*=filter], [role=radiogroup], [role=tablist]');
  await expect(filter.first(), 'FR-24 status filter control on /results').toBeVisible({ timeout: 5000 });
  const sel = page.locator('main select').first();
  await sel.selectOption({ label: 'ALERT' });
  await expect(page.locator('[data-testid=result-row]:visible')).toHaveCount(50);
  await sel.selectOption({ label: 'WARN' });
  await expect(page.locator('[data-testid=result-row]:visible')).toHaveCount(50);
  await sel.selectOption({ index: 0 });
  await expect(page.locator('[data-testid=result-row]:visible')).toHaveCount(300);
});
