/**
 * Shared helpers for the SupportTriage D4/D5 suite: test API, sessions,
 * batch submission, polling, telemetry and report utilities.
 */
import { request, expect, type APIRequestContext, type Page } from '@playwright/test';

export const BASE_URL = 'http://127.0.0.1:3430';
export const TEST_KEY = 'hw-test-key';
export const PASSWORD = 'Hw-test-pass';
export const FINAL = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'];

export type User = 'staff1' | 'staff2' | 'reviewer1' | 'admin1';

export interface Item {
  id: string;
  batch_id: number;
  item: number;
  unit: string;
  urgent: boolean;
  text: string;
  status: string;
  original_status: string | null;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  category: string | null;
  intent: string | null;
  conf_pct: number | null;
  reply_len: number | null;
  ttft_ms: number | null;
  error: string | null;
  received_at: string;
}

export interface SubmitResult {
  status: number;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Raw context without session (for test API and anonymous calls). */
export async function anonCtx(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: BASE_URL });
}

/** API context logged in as the given user. */
export async function userCtx(user: User): Promise<APIRequestContext> {
  const ctx = await request.newContext({ baseURL: BASE_URL });
  const res = await ctx.post('/api/login', { data: { username: user, password: PASSWORD } });
  if (res.status() !== 200) throw new Error(`login ${user} failed: ${res.status()}`);
  return ctx;
}

export async function testApi(path: string, data?: unknown, key: string | null = TEST_KEY): Promise<number> {
  const ctx = await anonCtx();
  const headers: Record<string, string> = key === null ? {} : { 'X-Test-Key': key };
  const res = await ctx.post(path, { headers, data: data ?? {} });
  const status = res.status();
  await ctx.dispose();
  return status;
}

export async function reset(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const s = await testApi('/api/test/reset');
    if (s === 200) return;
    await sleep(1000);
  }
  throw new Error('reset failed');
}

export async function setPaused(paused: boolean): Promise<void> {
  const s = await testApi('/api/test/dispatcher', { paused });
  if (s !== 200) throw new Error(`dispatcher ${paused} → ${s}`);
}

export async function submitApi(ctx: APIRequestContext, lines: string[], urgent = false): Promise<SubmitResult> {
  const res = await ctx.post('/api/batches', { data: { lines, urgent } });
  let body: Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  return { status: res.status(), body, headers: res.headers() };
}

export async function listItems(ctx: APIRequestContext): Promise<Item[]> {
  const res = await ctx.get('/api/items');
  if (res.status() !== 200) throw new Error(`GET /api/items → ${res.status()}`);
  const json = await res.json();
  return (Array.isArray(json) ? json : json.items) as Item[];
}

export async function getItem(ctx: APIRequestContext, id: string): Promise<Record<string, any>> {
  const res = await ctx.get(`/api/items/${id}`);
  const json = await res.json();
  return json.item ?? json;
}

/** Poll until `count` items exist and all are final. */
export async function waitFinal(ctx: APIRequestContext, count: number, timeoutMs = 60_000): Promise<Item[]> {
  const start = Date.now();
  let items: Item[] = [];
  while (Date.now() - start < timeoutMs) {
    items = await listItems(ctx);
    if (items.length >= count && items.every((i) => FINAL.includes(i.status))) return items;
    await sleep(500);
  }
  throw new Error(`timeout waiting ${count} final items; have ${items.length}: ${items.map((i) => i.status).join(',')}`);
}

export async function telemetry(): Promise<{ pending: number; upstreams: Array<Record<string, any>> }> {
  const ctx = await userCtx('admin1');
  const res = await ctx.get('/api/telemetry');
  const json = await res.json();
  await ctx.dispose();
  return json;
}

/** Submit normal batches (≤30) from `lines`, waiting while P > maxPending. */
export async function seed(ctx: APIRequestContext, lines: string[], maxPending = 170): Promise<void> {
  for (let i = 0; i < lines.length; i += 30) {
    const chunk = lines.slice(i, i + 30);
    for (;;) {
      const t = await telemetry();
      if (t.pending + chunk.length <= 200 && t.pending <= maxPending) break;
      await sleep(500);
    }
    const r = await submitApi(ctx, chunk);
    if (r.status !== 201) throw new Error(`seed batch → ${r.status} ${JSON.stringify(r.body)}`);
  }
}

/** Fill the queue (dispatcher must be paused) with Q-lines up to `target` items. */
export async function fillQueue(ctx: APIRequestContext, target: number, prefix = 'queued'): Promise<void> {
  let n = 0;
  while (n < target) {
    const size = Math.min(30, target - n);
    const lines = Array.from({ length: size }, (_, k) => `[[ORDER:90:120]] ${prefix} ${String(n + k + 1).padStart(3, '0')}`);
    const r = await submitApi(ctx, lines);
    if (r.status !== 201) throw new Error(`fillQueue → ${r.status}`);
    n += size;
  }
}

/**
 * Cleanup between tests: pause, wait until nothing is PROCESSING, reset
 * (reset also un-pauses), then reset again after in-flight calls settle.
 */
export async function quiesce(): Promise<void> {
  try {
    await setPaused(true);
    const ctx = await userCtx('reviewer1');
    const start = Date.now();
    while (Date.now() - start < 60_000) {
      const items = await listItems(ctx);
      if (!items.some((i) => i.status === 'PROCESSING')) break;
      await sleep(500);
    }
    await ctx.dispose();
  } catch {
    // stack may be in a special state (e.g. test API off) — reset below will report
  }
  await reset();
  await sleep(300);
  await reset();
}

export function bangkokDate(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d);
}

export function previousBangkokDate(): string {
  return bangkokDate(new Date(Date.now() - 24 * 3600 * 1000));
}

/** Avoid creating report data across Bangkok midnight. */
export async function avoidMidnight(): Promise<void> {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date());
  const [h, m, s] = parts.split(':').map(Number);
  if (h === 23 && m >= 50) {
    const wait = ((60 - m) * 60 - s + 30) * 1000;
    await sleep(wait);
  }
}

export function lines(n: number, make: (i: number) => string): string[] {
  return Array.from({ length: n }, (_, i) => make(i + 1));
}

export const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** Last address of a raw X-Upstream value ("a:8002, b:8001" → "b:8001"). */
export function lastUpstream(raw: string | null | undefined): string {
  const parts = String(raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

// ---------- UI helpers ----------

export async function uiLogin(page: Page, user: User): Promise<void> {
  await page.goto('/login');
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill(PASSWORD);
  await page.getByTestId('login-submit').click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function uiLogout(page: Page): Promise<void> {
  await page.getByTestId('logout').click();
  await expect(page).toHaveURL(/\/login/);
}

/** Submit through /submit; returns the POST /api/batches response. */
export async function uiSubmit(page: Page, text: string[], urgent = false): Promise<SubmitResult> {
  if ((await page.getByTestId('submit-text').count()) === 0) await page.goto('/submit');
  await page.getByTestId('submit-text').fill(text.join('\n'));
  const box = page.getByTestId('submit-urgent');
  if (urgent) await box.check();
  else await box.uncheck();
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/batches') && r.request().method() === 'POST'),
    page.getByTestId('submit-send').click(),
  ]);
  let body: Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  return { status: res.status(), body, headers: res.headers() };
}

/** Submit text exactly as typed (no join), for blank-line cases. */
export async function uiSubmitRaw(page: Page, raw: string): Promise<SubmitResult | null> {
  if ((await page.getByTestId('submit-text').count()) === 0) await page.goto('/submit');
  await page.getByTestId('submit-text').fill(raw);
  await page.getByTestId('submit-urgent').uncheck();
  const respP = page
    .waitForResponse((r) => r.url().endsWith('/api/batches') && r.request().method() === 'POST', { timeout: 5000 })
    .catch(() => null);
  await page.getByTestId('submit-send').click();
  const res = await respP;
  if (!res) return null;
  let body: Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  return { status: res.status(), body, headers: res.headers() };
}

/** submit-error is either not rendered or empty (no error shown). */
export async function expectNoSubmitError(page: Page): Promise<void> {
  const el = page.getByTestId('submit-error');
  if ((await el.count()) > 0) await expect(el).toBeEmpty();
}

export const rows = (page: Page) => page.getByTestId('result-row');

export function rowById(page: Page, id: string) {
  return page.locator(`[data-testid="result-row"]:has(a[href="/items/${id}"])`);
}

/** Open /results and wait until there are `count` rows, all final. */
export async function resultsFinal(page: Page, count: number, timeoutMs = 60_000): Promise<void> {
  await page.goto('/results');
  await expect
    .poll(
      async () => {
        const st = await rows(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.status ?? ''));
        return st.length === count && st.every((s) => ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'].includes(s));
      },
      { timeout: timeoutMs, intervals: [500] },
    )
    .toBe(true);
}

export async function rowData(page: Page): Promise<Array<Record<string, string>>> {
  return rows(page).evaluateAll((els) =>
    els.map((e) => ({ ...(e as HTMLElement).dataset, text: (e as HTMLElement).innerText } as Record<string, string>)),
  );
}

/** Render an HTML card in the page so API-level checks are visible in the GIF. */
export async function showCard(page: Page, title: string, rowsKv: Array<[string, string]>): Promise<void> {
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
  const body = rowsKv.map(([k, v]) => `<tr><td>${esc(k)}</td><td><code>${esc(v)}</code></td></tr>`).join('');
  await page.setContent(
    `<html><body style="font-family:sans-serif;padding:16px;background:#fff"><h2 style="margin:0 0 8px">${esc(title)}</h2>` +
      `<table border="1" cellpadding="4" style="border-collapse:collapse;font-size:14px">${body}</table></body></html>`,
  );
  await page.waitForTimeout(1200);
}

export async function overrideViaUi(page: Page, id: string, status: string, reason: string): Promise<void> {
  await rowById(page, id).getByTestId('override-open').click();
  await page.getByTestId('override-status').selectOption(status);
  await page.getByTestId('override-reason').fill(reason);
  await page.getByTestId('override-submit').click();
}
