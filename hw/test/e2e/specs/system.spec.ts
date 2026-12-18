/** 4.10 · load balancing, failover, health/test API/keys. */
import { test, expect } from '../helpers/fixtures';
import { uiLogin, uiSubmit, resultsFinal, rowData, userCtx, submitApi, waitFinal, lastUpstream, testApi, listItems, showCard, lines, pad, sleep } from '../helpers/api';
import { nginxLogLines, stopService, startService, webExec } from '../helpers/compose';

test('TC-SYS-1 two upstreams share load · request id and upstream match nginx log · 30 items within 60 s', async ({ page, openAs }) => {
  const before = nginxLogLines().length;
  await uiLogin(page, 'staff1');
  const t0 = Date.now();
  const r = await uiSubmit(page, lines(30, (i) => `[[ORDER:90:120]] lb ${pad(i)}`));
  expect(r.status).toBe(201);
  await resultsFinal(page, 30, 60_000);
  const elapsed = Date.now() - t0;
  expect(elapsed, 'all 30 final within 60 s').toBeLessThan(60_000);
  const data = await rowData(page);
  const ids = data.map((d) => d.requestId);
  ids.forEach((id) => expect(id).toMatch(/^[0-9a-f]{32}$/));
  expect(new Set(ids).size).toBe(30);
  const ports = new Set(data.map((d) => lastUpstream(d.upstream).split(':').pop()));
  expect([...ports].sort()).toEqual(['8001', '8002']);
  const admin = await openAs('admin1');
  await admin.goto('/telemetry');
  await expect(admin.getByTestId('telemetry-pending')).toHaveText('0');
  const ups = await admin.getByTestId('upstream-row').evaluateAll((els) => els.map((e) => ({ ...(e as HTMLElement).dataset })));
  expect(ups).toHaveLength(2);
  expect(ups.map((u) => String(u.upstream).split(':').pop()).sort()).toEqual(['8001', '8002']);
  ups.forEach((u) => { expect(u.state).toBe('up'); expect(Number(u.count)).toBeGreaterThan(0); });
  expect(ups.reduce((s, u) => s + Number(u.count), 0)).toBe(30);
  await sleep(1000);
  const fresh = nginxLogLines().slice(before).map((l) => l.split('|'));
  for (const d of data) {
    const matches = fresh.filter((f) => f[0] === d.requestId);
    expect(matches, `log line for ${d.requestId}`).toHaveLength(1);
    expect(matches[0][2], `upstream of ${d.requestId}`).toBe(d.upstream);
    expect(matches[0][5]).toBe('200');
    expect(matches[0][matches[0].length - 1]).toBe('hw-34b-cy2t4i');
  }
  await admin.waitForTimeout(800);
});

test('TC-SYS-3 health · both test APIs need the key · NGINX key · key not in browser bundle', async ({ page }) => {
  const health = await fetch('http://127.0.0.1:3430/api/health');
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ status: 'ok' });

  const codes: Array<[string, string]> = [];
  for (const [path, data] of [['/api/test/reset', {}], ['/api/test/dispatcher', { paused: true }]] as Array<[string, object]>) {
    for (const key of [null, 'wrong-key']) {
      const s = await testApi(path, data, key);
      codes.push([`${path} key=${key ?? 'none'}`, String(s)]);
      expect(s, `${path} key=${key}`).toBe(403);
    }
  }
  const ctx = await userCtx('staff1');
  const r = await submitApi(ctx, ['[[ORDER:90:120]] key check']);
  expect(r.status).toBe(201);
  const items = await waitFinal(ctx, 1, 30_000);
  expect(items[0].status, 'wrong key did not pause the dispatcher').toBe('OK');
  expect((await testApi('/api/test/dispatcher', { paused: true })), 'pause with key').toBe(200);
  expect((await testApi('/api/test/dispatcher', { paused: false })), 'resume with key').toBe(200);
  expect((await testApi('/api/test/reset')), 'reset with key').toBe(200);
  expect(await listItems(ctx)).toHaveLength(0);
  await ctx.dispose();
  const probe = (auth: string) => webExec(`node -e "fetch('http://nginx:8080/v1/chat/completions',{method:'POST',headers:${auth},body:'{}'}).then(r=>process.stdout.write(String(r.status)))"`).trim();
  const noAuth = probe("{'Content-Type':'application/json'}");
  const badAuth = probe("{'Content-Type':'application/json','Authorization':'Bearer wrong'}");
  expect(noAuth).toBe('401');
  expect(badAuth).toBe('401');
  const leaked = webExec('grep -rl "mock-only-not-a-secret" /app/.next/static | wc -l').trim();
  expect(leaked).toBe('0');
  await page.goto('/login');
  expect(await page.content()).not.toContain('mock-only-not-a-secret');
  await expect(page.getByTestId('build-stamp')).toContainText('mock');
  await showCard(page, 'TC-SYS-3 · health / test API / keys', [
    ['GET /api/health', '200 {"status":"ok"}'], ...codes,
    ['nginx without Authorization', noAuth], ['nginx Bearer wrong', badAuth], ['files in .next/static containing the key', leaked],
  ]);
});

test('TC-SYS-2 failover: mock-ai-1 stopped → 20 items, none ERROR (V16)', async ({ page, openAs }) => {
  try {
    stopService('mock-ai-1');
    await uiLogin(page, 'staff1');
    await showCard(page, 'TC-SYS-2', [['docker compose stop', 'mock-ai-1'], ['wait', '10 s']]);
    await sleep(10_000);
    const r = await uiSubmit(page, lines(20, (i) => `[[ORDER:90:120]] failover ${pad(i)}`));
    expect(r.status).toBe(201);
    await resultsFinal(page, 20, 60_000);
    const data = await rowData(page);
    expect(data.filter((d) => d.status === 'ERROR')).toHaveLength(0);
    data.forEach((d) => expect(lastUpstream(d.upstream)).toMatch(/:8001$/));
    const admin = await openAs('admin1');
    await admin.goto('/telemetry');
    await expect(admin.locator('[data-testid=upstream-row][data-upstream$=":8002"]')).toHaveAttribute('data-state', 'down');
    const up1 = admin.locator('[data-testid=upstream-row][data-upstream$=":8001"]');
    await expect(up1).toHaveAttribute('data-state', 'up');
    expect(Number(await up1.getAttribute('data-count'))).toBeGreaterThanOrEqual(20);
    await admin.waitForTimeout(800);
  } finally {
    await startService('mock-ai-1');
  }
});
