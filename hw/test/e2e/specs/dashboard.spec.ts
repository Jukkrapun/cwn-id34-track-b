/** TC-DASH-1 · Live Training Dashboard offline at 1280×720 (PRE-DASH). */
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { test, expect } from '../helpers/fixtures';
import { sleep } from '../helpers/api';

const DASH_DIR = path.resolve(__dirname, '..', '..', '..', 'app', 'dashboard');

test('TC-DASH-1 Live Training Dashboard shows 4 panels at 1280×720', async ({ page }) => {
  const proc: ChildProcess = spawn('python', ['serve.py', '--port', '8770'], { cwd: DASH_DIR, stdio: 'ignore' });
  try {
    let ok = false;
    for (let i = 0; i < 30 && !ok; i++) {
      try { const r = await page.request.get('http://127.0.0.1:8770/'); ok = r.status() === 200; await r.body(); } catch { await sleep(500); }
    }
    expect(ok, 'dashboard server HTTP 200').toBe(true);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('http://127.0.0.1:8770/');
    for (const id of ['#p-vast', '#p-gpu', '#p-train', '#p-eval']) {
      const box = await page.locator(id).boundingBox();
      expect(box, `${id} visible`).not.toBeNull();
      expect(box!.x + box!.width, `${id} right edge`).toBeLessThanOrEqual(1281);
      expect(box!.y + box!.height, `${id} bottom edge`).toBeLessThanOrEqual(721);
    }
    await expect(page.locator('#clock')).toHaveText(/\d{2}:\d{2}:\d{2}/);
    const scrollH = await page.evaluate(() => document.scrollingElement?.scrollHeight ?? 0);
    expect(scrollH).toBeLessThanOrEqual(720);
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(text).not.toMatch(/sk-[A-Za-z0-9]{8,}|Bearer\s+\S{8,}/);
    await page.waitForTimeout(1500);
  } finally {
    proc.kill();
  }
});
