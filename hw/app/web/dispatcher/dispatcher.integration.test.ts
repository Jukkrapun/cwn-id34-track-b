// ทดสอบรวม Dispatcher กับ PostgreSQL + NGINX + mock-ai จริง (ข้ามเมื่อไม่ได้ตั้ง B06_INTEGRATION=1)
// ล้างตาราง items · batches · attempts · upstream_stats ทุกครั้ง ห้ามชี้ไปฐานข้อมูลที่มีข้อมูลจริง
//   B06_INTEGRATION=1 AI_MODE=mock DATABASE_URL=postgres://hw:hw@127.0.0.1:55432/hw \
//   AI_BASE_URL=http://127.0.0.1:58080 AI_API_KEY=mock-only-not-a-secret npx vitest run dispatcher.integration

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { pool, query } from '../lib/db'
import { customerText, textLength } from '../lib/rules'
import { bus, type StreamEvent } from '../lib/stream-bus'
import { processItem, recoverInterrupted, startDispatcher, stopDispatcher, type Job } from './index'

const enabled = process.env.B06_INTEGRATION === '1'

interface Row {
  id: string
  idx: number
  urgent: boolean
  status: string
  system_status: string | null
  seq: string | null
  attempts: number
  ttft_ms: number | null
  last_upstream: string | null
  last_request_id: string | null
  reply_text: string | null
  reply_draft: string
  error: string | null
  answer: { category: string; conf_pct: number; reply_len: number } | null
  batch_id: string
}

let userId = 0

async function reset() {
  await query('TRUNCATE overrides, attempts, items, batches, upstream_stats RESTART IDENTITY')
  await query('ALTER SEQUENCE item_seq RESTART WITH 1')
  await query('UPDATE dispatcher_state SET paused = false, consecutive_urgent = 0 WHERE id = 1')
}

async function setPaused(paused: boolean) {
  await query('UPDATE dispatcher_state SET paused = $1 WHERE id = 1', [paused])
  bus.emit('dispatcher', { paused })
}

async function submit(lines: string[], urgent = false): Promise<string> {
  const { rows: [b] } = await query<{ id: string }>(
    `INSERT INTO batches (user_id, unit, urgent, item_count) VALUES ($1, 'U2', $2, $3) RETURNING id`,
    [userId, urgent, lines.length])
  for (let i = 0; i < lines.length; i++) {
    await query(
      `INSERT INTO items (batch_id, idx, unit, urgent, line, customer_text, text_len)
       VALUES ($1, $2, 'U2', $3, $4, $5, $6)`,
      [b.id, i + 1, urgent, lines[i], customerText(lines[i], 'mock'), textLength(lines[i], 'mock')])
  }
  bus.emit('outbox', lines.length)
  return b.id
}

async function items(batchIds?: string[]): Promise<Row[]> {
  const { rows } = await query<Row>(
    `SELECT id, idx, urgent, status, system_status, seq::text, attempts, ttft_ms, last_upstream,
            last_request_id, reply_text, reply_draft, error, answer, batch_id::text
       FROM items WHERE $1::bigint[] IS NULL OR batch_id = ANY($1::bigint[])
      ORDER BY batch_id, idx`, [batchIds ?? null])
  return rows
}

const FINAL = new Set(['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'])

async function waitFinal(batchIds: string[], timeoutMs: number): Promise<Row[]> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const rows = await items(batchIds)
    if (rows.every((r) => FINAL.has(r.status))) return rows
    if (Date.now() > deadline) throw new Error(`not final: ${rows.filter((r) => !FINAL.has(r.status)).length}`)
    await new Promise((r) => setTimeout(r, 100))
  }
}

describe.skipIf(!enabled)('Dispatcher × PostgreSQL × NGINX × mock-ai', () => {
  beforeAll(async () => {
    await reset()
    const { rows: [u] } = await query<{ id: number }>(`
      INSERT INTO users (username, password_hash, role, unit) VALUES ('b06-it', 'x', 'submitter', 'U2')
      ON CONFLICT (username) DO UPDATE SET unit = 'U2' RETURNING id`)
    userId = u.id
    startDispatcher()
  })
  afterAll(async () => {
    stopDispatcher()
    await new Promise((r) => setTimeout(r, 300))
    await pool.end()
  })
  beforeEach(reset)

  it('ชุด 30 รายการเสร็จภายใน 60 วินาที · seq ตามลำดับ · ttft · X-Upstream 2 ที่อยู่ · upstream_stats', async () => {
    const lines = Array.from({ length: 30 }, (_, i) =>
      i === 0 ? '[[REFUND:75:120]] refund please'
        : i === 1 ? '[[ORDER:59:120]] where is it'
          : i === 2 ? 'help'
            : `[[ORDER:90:120]] where is it ${i}`)
    const t0 = Date.now()
    const b = await submit(lines)
    const rows = await waitFinal([b], 60_000)
    const elapsed = Date.now() - t0
    console.log(`30 items final in ${elapsed} ms`)
    expect(elapsed).toBeLessThan(60_000)
    expect(rows.map((r) => Number(r.seq))).toEqual(Array.from({ length: 30 }, (_, i) => i + 1))
    expect(rows.map((r) => r.status).slice(0, 4)).toEqual(['ALERT', 'WARN', 'INVALID', 'OK'])
    for (const r of rows) {
      expect(r.system_status).toBe(r.status)
      expect(r.attempts).toBe(1)
      expect(Number.isInteger(r.ttft_ms) && r.ttft_ms! > 0).toBe(true)
      expect(r.last_request_id).toMatch(/^[0-9a-f]{32}$/)
      expect(r.last_upstream).toMatch(/:\d+$/)
      expect(r.reply_text).toBe('x'.repeat(120))
      expect(r.reply_draft).toBe(r.reply_text)
    }
    expect(rows[0].answer).toMatchObject({ category: 'REFUND', conf_pct: 75, reply_len: 120 })
    const { rows: stats } = await query<{ upstream: string; count: number; last_result: string }>(
      'SELECT upstream, count, last_result FROM upstream_stats ORDER BY upstream')
    console.log('upstream_stats', stats)
    expect(stats).toHaveLength(2)
    expect(stats.every((s) => s.count > 0 && s.last_result === 'ok')).toBe(true)
    expect(stats.reduce((a, s) => a + s.count, 0)).toBe(30)
    const { rows: [a] } = await query<{ n: number }>('SELECT count(*)::int AS n FROM attempts WHERE error IS NULL AND t_first IS NOT NULL')
    expect(a.n).toBe(30)
  }, 70_000)

  it('G4 (V9): หยุด → ปกติ 10 · ด่วน 5 + 5 → เปิด → ด่วนติดกันไม่เกิน 4 ขณะมีปกติรอ', async () => {
    await setPaused(true)
    const normal = await submit(Array.from({ length: 10 }, (_, i) => `[[ORDER:90:20]] normal ${i + 1}`))
    const u1 = await submit(Array.from({ length: 5 }, (_, i) => `[[ORDER:90:20]] urgent ${i + 1}`), true)
    const u2 = await submit(Array.from({ length: 5 }, (_, i) => `[[ORDER:90:20]] urgent ${i + 6}`), true)
    await new Promise((r) => setTimeout(r, 600))
    expect((await items()).every((r) => r.status === 'QUEUED' && r.seq === null)).toBe(true)
    await setPaused(false)
    const rows = await waitFinal([normal, u1, u2], 60_000)
    const order = [...rows].sort((a, b) => Number(a.seq) - Number(b.seq))
      .map((r) => (r.urgent ? 'U' : 'N'))
      .join('')
    expect(order).toBe('UUUUNUUUUNUUNNNNNNNN')
    const firstNormal3 = Number(rows.find((r) => !r.urgent && r.idx === 3)!.seq)
    expect(rows.filter((r) => r.urgent).every((r) => Number(r.seq) < firstNormal3)).toBe(true)
  }, 70_000)

  it('G5 (V10): fail2 → ผลปกติ attempts 3 · poison → ERROR attempts 3 · รายการอื่นครบ', async () => {
    const b = await submit([
      '[[ORDER:90:120]] fail2 where is it',
      '[[ORDER:90:120]] poison where is it',
      '[[ORDER:90:120]] where is it',
    ])
    const [fail2, poison, ok] = await waitFinal([b], 60_000)
    expect(fail2).toMatchObject({ status: 'OK', attempts: 3 })
    expect(poison).toMatchObject({ status: 'ERROR', system_status: 'ERROR', attempts: 3, error: 'http_500', answer: null })
    expect(ok).toMatchObject({ status: 'OK', attempts: 1 })
    const { rows } = await query<{ item_id: string; n: number; http_status: number; error: string | null }>(
      'SELECT item_id, n, http_status, error FROM attempts ORDER BY item_id, n')
    expect(rows.filter((r) => r.item_id === fail2.id).map((r) => r.http_status)).toEqual([500, 500, 200])
    expect(rows.filter((r) => r.item_id === poison.id).map((r) => r.error)).toEqual(['http_500', 'http_500', 'http_500'])
    expect(Number(fail2.seq)).toBe(1)
  }, 70_000)

  it('SSE relay (TC-SSE-1): snapshot → ttft → delta ≥ 3 ครั้ง → final ผ่าน bus ช่อง item:<id>', async () => {
    await setPaused(true)
    const b = await submit(['[[ORDER:90:120]] where is it'])
    const [row] = await items([b])
    const events: StreamEvent[] = []
    const done = new Promise<void>((resolve) => {
      bus.on(`item:${row.id}`, (e: StreamEvent) => {
        events.push(e)
        if (e.type === 'final') resolve()
      })
    })
    await setPaused(false)
    await done
    expect(events[0]).toMatchObject({ type: 'snapshot', reply_draft: '', status: 'PROCESSING', attempts: 1 })
    expect(events[1].type).toBe('ttft')
    const deltas = events.filter((e) => e.type === 'delta')
    expect(deltas.length).toBeGreaterThanOrEqual(3)
    expect(deltas.map((e) => (e as { text: string }).text).join('')).toBe('x'.repeat(120))
    expect(events.at(-1)).toMatchObject({ type: 'final', status: 'OK', attempts: 1 })
    const ttft = events[1] as { ttft_ms: number }
    expect(Number.isInteger(ttft.ttft_ms) && ttft.ttft_ms > 0).toBe(true)
  }, 30_000)

  // จำลอง process ตายกลางความพยายามครั้งที่ n: attempts = n ถูกเขียนก่อนส่ง (7.3) แต่ยังไม่มีแถว ATTEMPTS ของครั้งนั้น
  async function interruptAt(line: string, n: number, failed: number[]): Promise<{ b: string; id: string }> {
    const b = await submit([line])
    const [row] = await items([b])
    await query(`UPDATE items SET status = 'PROCESSING', picked_at = now(), seq = nextval('item_seq'), attempts = $2
                  WHERE id = $1`, [row.id, n])
    for (const k of failed) {
      await query(`INSERT INTO attempts (item_id, n, t_end, http_status, error) VALUES ($1, $2, now(), 500, 'http_500')`,
        [row.id, k])
    }
    return { b, id: row.id }
  }

  async function attemptRows(itemId: string) {
    const { rows } = await query<{ n: number; http_status: number | null; error: string | null }>(
      'SELECT n, http_status, error FROM attempts WHERE item_id = $1 ORDER BY n', [itemId])
    return rows
  }

  async function upstreamTotals() {
    const { rows: [s] } = await query<{ ok: number; fail: number }>(`
      SELECT COALESCE(sum(count), 0)::int AS ok, count(*) FILTER (WHERE last_result = 'fail')::int AS fail
        FROM upstream_stats`)
    return s
  }

  it('restart (7.3): ค้างที่ครั้งที่ 2 → QUEUED คง seq และ attempts · ส่งต่อด้วย X-Attempt 3 เพียงครั้งเดียว', async () => {
    await setPaused(true)
    // fail2 ตอบ 200 เฉพาะ X-Attempt = 3 → คำขอแรกหลัง restart ได้ 200 แปลว่าส่ง X-Attempt 3 (ไม่ใช่ 2 ซ้ำ)
    const { b, id } = await interruptAt('[[ORDER:90:120]] fail2 where is it', 2, [1])
    expect(await recoverInterrupted()).toBe(1)
    const [requeued] = await items([b])
    expect(requeued).toMatchObject({ status: 'QUEUED', attempts: 2, seq: '1' })
    expect((await attemptRows(id)).map((r) => r.error)).toEqual(['http_500', 'interrupted'])
    await setPaused(false)
    const [final] = await waitFinal([b], 20_000)
    expect(final).toMatchObject({ status: 'OK', attempts: 3, seq: '1' })
    expect(await attemptRows(id)).toEqual([
      { n: 1, http_status: 500, error: 'http_500' },
      { n: 2, http_status: null, error: 'interrupted' },
      { n: 3, http_status: 200, error: null },
    ])
    expect(await upstreamTotals()).toEqual({ ok: 1, fail: 0 })
  }, 30_000)

  it('restart (7.3 · G5): ค้างที่ครั้งที่ 3 → ERROR attempts 3 โดยไม่ส่งครั้งที่ 4', async () => {
    await setPaused(true)
    const { b, id } = await interruptAt('[[ORDER:90:120]] where is it', 3, [1, 2])
    expect(await recoverInterrupted()).toBe(1)
    expect((await items([b]))[0]).toMatchObject({ status: 'QUEUED', attempts: 3, seq: '1' })
    await setPaused(false)
    const [final] = await waitFinal([b], 20_000)
    expect(final).toMatchObject({ status: 'ERROR', system_status: 'ERROR', attempts: 3, error: 'interrupted', answer: null })
    expect((await attemptRows(id)).map((r) => r.n)).toEqual([1, 2, 3])
    expect(await upstreamTotals()).toEqual({ ok: 0, fail: 0 }) // ไม่มีคำขอถึง NGINX
  }, 30_000)

  it('ผล HTTP 200 กับสถานะสุดท้ายอยู่ใน transaction เดียว · ตายก่อน COMMIT → ไม่มีแถว 200 ค้างโดยรายการไม่จบ', async () => {
    await query(`
      CREATE OR REPLACE FUNCTION b06_crash_on_final() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.status IN ('OK','WARN','ALERT','INVALID','ERROR') AND NEW.line LIKE '%crash-on-final%' THEN
          RAISE EXCEPTION 'simulated crash before COMMIT';
        END IF;
        RETURN NEW;
      END $$`)
    await query(`CREATE OR REPLACE TRIGGER b06_crash_on_final BEFORE UPDATE OF status ON items
                 FOR EACH ROW EXECUTE FUNCTION b06_crash_on_final()`)
    try {
      await setPaused(true)
      // ครั้งที่ 1–2 ได้ 500 · ครั้งที่ 3 ได้ 200 แต่บันทึกสถานะสุดท้ายล้มเหลว
      const { rows: [job] } = await query<Job>(`
        UPDATE items SET status = 'PROCESSING', picked_at = now(), seq = nextval('item_seq')
         WHERE batch_id = $1
        RETURNING id, line, customer_text, text_len, urgent, seq::text AS seq, attempts`,
        [await submit(['[[ORDER:90:120]] fail2 crash-on-final'])])
      await expect(processItem(job)).rejects.toThrow(/simulated crash/)
      expect((await items())[0]).toMatchObject({ status: 'PROCESSING', attempts: 3 })
      expect((await attemptRows(job.id)).map((r) => r.http_status)).toEqual([500, 500])
      expect((await upstreamTotals()).ok).toBe(0)
    } finally {
      await query('DROP TRIGGER IF EXISTS b06_crash_on_final ON items')
      await query('DROP FUNCTION IF EXISTS b06_crash_on_final()')
    }
  }, 30_000)
})
