/** TC-SSE-1 · reply-draft grows during streaming and data-ttft-ms is set. */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, uiSubmit, setPaused, FINAL } from '../helpers/api';

test('TC-SSE-1 reply-draft streams chunk by chunk with data-ttft-ms', async ({ page }) => {
  await uiLogin(page, 'staff1');
  await setPaused(true);
  const res = await uiSubmit(page, ['[[ORDER:90:120]] where is it']);
  expect(res.status).toBe(201);
  const id = (res.body.ids as string[])[0];
  await page.goto(`/items/${id}`);
  const draft = page.getByTestId('reply-draft');
  await expect(draft).toHaveText('');
  // keep the reply box on screen so the GIF shows the text streaming
  await draft.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.evaluate(() => {
    const w = window as unknown as { __lens: Array<[number, string]> };
    w.__lens = [];
    const el = document.querySelector('[data-testid=reply-draft]') as HTMLElement;
    const st = () => (document.querySelector('[data-testid=item-status]')?.textContent ?? '').trim();
    new MutationObserver(() => w.__lens.push([el.textContent?.length ?? 0, st()])).observe(el, {
      childList: true, subtree: true, characterData: true,
    });
  });
  await setPaused(false);
  await expect(page.getByTestId('item-status')).toHaveText(/^(OK|WARN|ALERT|INVALID|ERROR)$/, { timeout: 30_000 });
  const lens = await page.evaluate(() => (window as unknown as { __lens: Array<[number, string]> }).__lens);
  const growthBeforeFinal = lens.filter(([, s], i) => !FINAL.includes(s) && i > 0 && lens[i][0] > lens[i - 1][0]).length
    + (lens.length && !FINAL.includes(lens[0][1]) && lens[0][0] > 0 ? 1 : 0);
  test.info().annotations.push({ type: 'lens', description: JSON.stringify(lens) });
  expect(growthBeforeFinal, `reply-draft growth events before final status: ${JSON.stringify(lens)}`).toBeGreaterThanOrEqual(3);
  await expect(draft).toHaveText('x'.repeat(120));
  const ttft = await draft.getAttribute('data-ttft-ms');
  expect(ttft).toMatch(/^\d+$/);
  expect(Number(ttft)).toBeGreaterThan(0);
  await expect(page.getByTestId('item-status')).toHaveText('OK');
  await page.waitForTimeout(1500);
});
