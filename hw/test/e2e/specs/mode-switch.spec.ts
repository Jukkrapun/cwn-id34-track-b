/** TC-SYS-4 · FR-20 switch modes through environment only (same image) · test API off → 404. */
import path from 'node:path';
import { test, expect } from '../helpers/fixtures';
import { userCtx, submitApi, waitFinal, reset, testApi, showCard, lastUpstream, uiLogin } from '../helpers/api';
import { webWithOverride, restoreWeb, compose, FIXTURES, webIsDefault } from '../helpers/compose';

const L500 = '[[ORDER:90:120]] ' + 'a'.repeat(500);

test('TC-SYS-4 FR-20 switch AI_MODE · AI_BASE_URL · AI_API_KEY by env · test API off gives 404', async ({ page }) => {
  test.setTimeout(480_000);
  const log: Array<[string, string]> = [];
  try {
    // a) GPU mode against the stub with another key
    await webWithOverride('gpu-stub.yml');
    await reset();
    await page.goto('/login');
    await expect(page.getByTestId('build-stamp')).toContainText('gpu');
    await expect(page.getByTestId('build-stamp')).toContainText('fr20-test');
    let ctx = await userCtx('staff1');
    const a = await submitApi(ctx, ['where is my order']);
    expect(a.status).toBe(201);
    const [ia] = await waitFinal(ctx, 1, 60_000);
    expect(ia.status).toBe('OK');
    const stubLog = JSON.parse(compose(['exec', '-T', 'stub-ai', 'node', '-e',
      "fetch('http://127.0.0.1:8090/_log').then(r=>r.text()).then(t=>process.stdout.write(t))"],
      [path.join(FIXTURES, 'compose.stub.yml')]) || '[]') as Array<{ path: string; authorization: string; user: string }>;
    const calls = stubLog.filter((e) => e.path === '/v1/chat/completions');
    expect(calls).toHaveLength(1);
    expect(calls[0].authorization).toBe('Bearer fr20-test-key');
    expect(calls[0].user).toBe('where is my order');
    const g2 = await submitApi(ctx, [L500]);
    expect(g2.status, 'GPU mode counts the mock prefix (517 > 500)').toBe(400);
    expect(g2.body.rule).toBe('G2');
    log.push(['a) build-stamp', 'gpu · fr20-test'], ['a) stub got', `${calls.length} call · Bearer fr20-*** · "${calls[0].user}"`], ['a) L500 in gpu mode', `HTTP ${g2.status} ${g2.body.rule}`]);
    await uiLogin(page, 'staff1');
    await page.goto('/results');
    await page.waitForTimeout(1200);
    await ctx.dispose();

    // b) unreachable upstream
    await webWithOverride('bad-url.yml');
    await reset();
    ctx = await userCtx('staff1');
    await submitApi(ctx, ['[[ORDER:90:120]] where is it']);
    const [ib] = await waitFinal(ctx, 1, 60_000);
    expect(ib.status).toBe('ERROR');
    expect(ib.attempts).toBe(3);
    expect(String(ib.error)).toMatch(/^(connect|http_5)/);
    log.push(['b) AI_BASE_URL=http://nginx:9999', `${ib.status} · attempts ${ib.attempts} · ${ib.error}`]);
    await ctx.dispose();

    // c) wrong key
    await webWithOverride('bad-key.yml');
    await reset();
    ctx = await userCtx('staff1');
    await submitApi(ctx, ['[[ORDER:90:120]] where is it']);
    const [ic] = await waitFinal(ctx, 1, 60_000);
    expect(ic.status).toBe('ERROR');
    expect(ic.attempts).toBe(3);
    expect(ic.error).toBe('http_401');
    log.push(['c) AI_API_KEY=wrong-key', `${ic.status} · attempts ${ic.attempts} · ${ic.error}`]);
    await uiLogin(page, 'staff1');
    await page.goto('/results');
    await page.waitForTimeout(1200);
    await ctx.dispose();

    // d) test API disabled
    await webWithOverride('testapi-off.yml');
    const r404 = await testApi('/api/test/reset');
    const d404 = await testApi('/api/test/dispatcher', { paused: false });
    expect(r404).toBe(404);
    expect(d404).toBe(404);
    log.push(['d) ENABLE_TEST_API=0', `reset ${r404} · dispatcher ${d404}`]);
  } finally {
    // e) always restore the original .env configuration
    await restoreWeb();
  }
  expect(webIsDefault()).toBe(true);
  await reset();
  const ctx = await userCtx('staff1');
  await submitApi(ctx, ['[[ORDER:90:120]] where is it']);
  const [ie] = await waitFinal(ctx, 1, 60_000);
  await ctx.dispose();
  expect(ie.status).toBe('OK');
  expect(ie.attempts).toBe(1);
  expect(lastUpstream(ie.upstream)).toMatch(/:(8001|8002)$/);
  await page.goto('/login');
  await expect(page.getByTestId('build-stamp')).toContainText('mock');
  log.push(['e) restored .env', `build-stamp mock · ${ie.status} via ${lastUpstream(ie.upstream)}`]);
  await showCard(page, 'TC-SYS-4 · FR-20 mode switch by environment only', log);
});
