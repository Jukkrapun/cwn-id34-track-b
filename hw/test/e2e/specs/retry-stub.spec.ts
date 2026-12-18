/** TC-G5-3 · other G5 failure kinds through the test-only stub upstream (P2 · API level). */
import { test, expect } from '../helpers/fixtures';
import { userCtx, submitApi, waitFinal, getItem, showCard, sleep, uiLogin } from '../helpers/api';
import { webWithOverride, restoreWeb, webEnv, compose } from '../helpers/compose';

test('TC-G5-3 G5 stream broken · bad JSON · 58 s OK · 62 s timeout via stub upstream', async ({ page }) => {
  test.setTimeout(480_000);
  try {
    await webWithOverride('stub-mock.yml');
    expect(webEnv('AI_BASE_URL')).toBe('http://stub-ai:8090');
    const { reset } = await import('../helpers/api');
    await reset();
    const ctx = await userCtx('staff1');
    const names = ['stub-broken', 'stub-badjson', 'stub-slow58', 'stub-slow62', 'stub-ok'];
    const r = await submitApi(ctx, names.map((n) => `[[ORDER:90:120]] ${n} order`));
    expect(r.status).toBe(201);
    const ids = r.body.ids as string[];
    await uiLogin(page, 'staff1');
    await page.goto('/results');
    await page.waitForTimeout(2000);
    await waitFinal(ctx, 5, 300_000);
    await page.reload();
    await page.waitForTimeout(1500);
    const got: Record<string, Record<string, any>> = {};
    for (let i = 0; i < names.length; i++) got[names[i]] = await getItem(ctx, ids[i]);
    await ctx.dispose();
    const stubLog = JSON.parse(compose(['exec', '-T', 'stub-ai', 'node', '-e',
      "fetch('http://127.0.0.1:8090/_log').then(r=>r.text()).then(t=>process.stdout.write(t))"],
      [require('node:path').join(__dirname, '..', 'fixtures', 'compose.stub.yml')]) || '[]') as Array<{ user: string }>;
    const slow62Calls = stubLog.filter((e) => e.user.includes('stub-slow62')).length;
    await showCard(page, 'TC-G5-3 · results via stub-ai', names.map((n) => [n,
      `${got[n].status} · attempts ${got[n].attempts} · error ${got[n].error ?? '-'} · answer ${got[n].answer === null ? 'null' : 'set'}`] as [string, string])
      .concat([['stub calls for stub-slow62', String(slow62Calls)]]));
    expect(got['stub-broken']).toMatchObject({ status: 'ERROR', attempts: 3, error: 'stream_broken', answer: null });
    expect(got['stub-badjson']).toMatchObject({ status: 'ERROR', attempts: 3, error: 'unparseable_json', answer: null });
    expect(got['stub-slow58']).toMatchObject({ status: 'OK', attempts: 1 });
    expect(got['stub-slow62']).toMatchObject({ status: 'ERROR', attempts: 3, error: 'timeout' });
    expect((got['stub-slow62'].attempt_log as unknown[]).length).toBe(3);
    expect(got['stub-ok']).toMatchObject({ status: 'OK', attempts: 1 });
    expect(slow62Calls).toBe(3);
    await sleep(500);
  } finally {
    await restoreWeb();
  }
  await page.goto('/login');
  await expect(page.getByTestId('build-stamp')).toContainText('mock');
});
