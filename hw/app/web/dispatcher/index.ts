// Outbox Dispatcher แบบสตรีม (DESIGN 6.1–6.4 · 7.2–7.6) · รันเป็น background loop ใน process ของ web
// เริ่มจาก instrumentation.ts · ทำงานเหมือนกันทั้ง AI_MODE=mock และ AI_MODE=gpu (ต่างกันแค่ user content)
// G4 หยิบตามลำดับรับด้วย FOR UPDATE SKIP LOCKED · ด่วนติดกันได้ไม่เกิน 4 ขณะมีงานปกติรอ · seq กำหนดครั้งแรกเท่านั้น
// G5 ส่งได้ไม่เกิน 3 ครั้งต่อรายการ (non-200 · timeout 60 s · เชื่อมต่อไม่ได้ · สตรีมขาด · JSON แปลงไม่ได้)

import http from 'node:http'
import https from 'node:https'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import type { PoolClient } from 'pg'
import { pool, tx } from '../lib/db'
import { StreamAccumulator, parseJsonObject, type ParseResult, type Raw } from '../lib/parse'
import { aiMode, decide, type FinalStatus } from '../lib/rules'
import { bus, publish, type StreamEvent } from '../lib/stream-bus'

export const MAX_ATTEMPTS = 3
export const URGENT_RUN = 4
export const ATTEMPT_TIMEOUT_MS = 60_000
const IDLE_MS = 200
const RETRY_STEP_MS = 500
const MAX_TOKENS = 256

// ต้องตรงกับ code block "System prompt" ใน ai/prompt.md ทุกตัวอักษร (ต่อด้วย \n ไม่มี \n ท้าย)
// web ถูก build จาก context ./web จึงอ่านไฟล์ ai/prompt.md ตอนรันไม่ได้ · tests/dispatcher.test.ts ตรวจว่าตรงกัน
export const SYSTEM_PROMPT = [
  'You are a customer-support triage assistant for an online store.',
  'Classify the customer message into exactly one category and one intent from this list:',
  'ACCOUNT: create_account, delete_account, edit_account, recover_password, registration_problems, switch_account',
  'ORDER: cancel_order, change_order, place_order, track_order',
  'REFUND: check_refund_policy, get_refund, track_refund',
  'CONTACT: contact_customer_service, contact_human_agent',
  'INVOICE: check_invoice, get_invoice',
  'PAYMENT: check_payment_methods, payment_issue',
  'FEEDBACK: complaint, review',
  'DELIVERY: delivery_options, delivery_period',
  'SHIPPING: change_shipping_address, set_up_shipping_address',
  'SUBSCRIPTION: newsletter_subscription',
  'CANCEL: check_cancellation_fee',
  'Then draft a short, polite reply in English (at most 300 characters).',
  'Answer with one JSON object only, keys in this order:',
  '{"category": "<CATEGORY>", "intent": "<intent>", "reply": "<reply>"}',
  'Do not write anything outside the JSON object.',
].join('\n')

function report(action: string, error: unknown) {
  console.error(`[dispatcher] ${action}:`, error instanceof Error ? error.message : error)
}

// ---------- G4 · การหยิบ ----------

export interface Job {
  id: string
  line: string
  customer_text: string
  text_len: number
  urgent: boolean
  seq: string
  attempts: number
}

/** หยิบ 1 รายการตาม DESIGN 7.2 · ล็อกแถว dispatcher_state ทำให้ seq เรียงตามลำดับการหยิบจริง */
export async function pickNext(): Promise<Job | null> {
  return tx(async (c) => {
    const { rows: [state] } = await c.query<{ paused: boolean; consecutive_urgent: number }>(
      'SELECT paused, consecutive_urgent FROM dispatcher_state WHERE id = 1 FOR UPDATE',
    )
    if (!state || state.paused) return null
    const { rows: [queue] } = await c.query<{ has_normal: boolean; has_urgent: boolean }>(`
      SELECT EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = false) AS has_normal,
             EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = true)  AS has_urgent`)
    if (!queue.has_normal && !queue.has_urgent) return null
    const wantUrgent = queue.has_urgent && !(state.consecutive_urgent >= URGENT_RUN && queue.has_normal)
    const { rows: [job] } = await c.query<Job>(`
      WITH next AS (
        SELECT i.id FROM items i JOIN batches b ON b.id = i.batch_id
         WHERE i.status = 'QUEUED' AND i.urgent = $1
         ORDER BY b.id, i.idx
         LIMIT 1 FOR UPDATE OF i SKIP LOCKED
      )
      UPDATE items SET status = 'PROCESSING', picked_at = now(),
                       seq = COALESCE(seq, nextval('item_seq'))
        FROM next WHERE items.id = next.id
      RETURNING items.id, items.line, items.customer_text, items.text_len, items.urgent,
                items.seq::text AS seq, items.attempts`, [wantUrgent])
    if (!job) return null
    await c.query(`
      UPDATE dispatcher_state
         SET consecutive_urgent = CASE WHEN $1 THEN consecutive_urgent + 1 ELSE 0 END
       WHERE id = 1`, [wantUrgent])
    return job
  })
}

/**
 * Dispatcher เริ่มต้น (DESIGN 7.3): รายการที่ค้าง PROCESSING จากการ restart คืนเป็น QUEUED โดยคง seq และ attempts เดิม
 * attempts ถูกเขียนก่อนส่งทุกครั้ง ความพยายามที่ถูกตัดกลางคันจึงอาจถึง upstream แล้ว → นับเป็น 1 ครั้งของ G5
 * และบันทึกแถว ATTEMPTS error = 'interrupted' · ครั้งถัดไปส่ง X-Attempt = attempts + 1 · ครบ 3 แล้ว → ERROR ไม่มีครั้งที่ 4
 */
export async function recoverInterrupted(): Promise<number> {
  return tx(async (c) => {
    await c.query(`
      INSERT INTO attempts (item_id, n, t_send, error)
      SELECT i.id, g.n, COALESCE(prev.t_end, i.picked_at, now()), 'interrupted'
        FROM items i
       CROSS JOIN LATERAL generate_series(1, i.attempts) AS g(n)
        LEFT JOIN LATERAL (SELECT max(a.t_end) AS t_end FROM attempts a
                            WHERE a.item_id = i.id AND a.n < g.n) prev ON true
       WHERE i.status = 'PROCESSING'
      ON CONFLICT (item_id, n) DO NOTHING`)
    const { rowCount } = await c.query(`
      UPDATE items SET status = 'QUEUED', reply_draft = '', ttft_ms = NULL
       WHERE status = 'PROCESSING'`)
    return rowCount ?? 0
  })
}

// ---------- 6.1–6.3 · ส่งคำขอแบบสตรีม ----------

export interface StreamResult {
  ok: boolean
  /** null เมื่อสำเร็จ · http_<code> · timeout · connect: … · stream_broken · unparseable_json */
  error: string | null
  httpStatus: number | null
  upstream: string | null
  requestId: string | null
  tSend: Date
  tFirst: Date | null
  tEnd: Date
  ttftMs: number | null
  /** ได้ HTTP 200 และ [DONE] */
  completed: boolean
  parsed: ParseResult | null
  text: string
}

export interface StreamRequest {
  url: string
  apiKey: string
  body: unknown
  headers?: Record<string, string>
  timeoutMs?: number
  /** delta.content ที่ไม่ว่างแต่ละ chunk พร้อมข้อความเต็มที่สะสมถึงตอนนี้ */
  onContent?: (delta: string, fullText: string) => void
  onFirstContent?: (ttftMs: number) => void
}

const agents = {
  'http:': new http.Agent({ keepAlive: true, timeout: 15_000 }),
  'https:': new https.Agent({ keepAlive: true, timeout: 15_000 }),
}

function header(res: http.IncomingMessage, name: string): string | null {
  const v = res.headers[name]
  const s = Array.isArray(v) ? v[0] : v
  return s && s.trim() ? s.trim() : null
}

/** POST แบบสตรีม 1 ครั้ง · ไม่โยน error · timeout นับจากส่งคำขอถึง [DONE] */
export function streamCompletion(req: StreamRequest): Promise<StreamResult> {
  const url = new URL(req.url)
  const payload = JSON.stringify(req.body)
  const acc = new StreamAccumulator()
  const t0 = performance.now()
  const tSend = new Date()
  let httpStatus: number | null = null
  let upstream: string | null = null
  let requestId: string | null = null
  let tFirst: Date | null = null
  let ttftMs: number | null = null

  return new Promise((resolve) => {
    let settled = false
    const finish = (error: string | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) request.destroy()
      let parsed: ParseResult | null = null
      if (!error) {
        parsed = acc.result()
        if (!parsed.ok) error = parsed.error
      }
      resolve({
        ok: error === null, error, httpStatus, upstream, requestId,
        tSend, tFirst, tEnd: new Date(), ttftMs,
        completed: httpStatus === 200 && acc.done,
        parsed, text: acc.text,
      })
    }
    const timer = setTimeout(() => finish('timeout'), req.timeoutMs ?? ATTEMPT_TIMEOUT_MS)

    const send = url.protocol === 'https:' ? https.request : http.request
    const request = send(url, {
      method: 'POST',
      agent: agents[url.protocol as 'http:' | 'https:'],
      headers: {
        Authorization: `Bearer ${req.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'Content-Length': Buffer.byteLength(payload),
        ...req.headers,
      },
    }, (res) => {
      httpStatus = res.statusCode ?? 0
      upstream = header(res, 'x-upstream')
      requestId = header(res, 'x-request-id')?.split(',')[0].trim() ?? null
      if (httpStatus !== 200) {
        res.resume()
        res.on('end', () => finish(`http_${httpStatus}`))
        res.on('close', () => finish(`http_${httpStatus}`))
        return
      }
      res.setEncoding('utf8')
      let buf = ''
      const handleLine = (raw: string) => {
        const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
        if (!line.startsWith('data:')) return
        let delta: string
        try {
          delta = acc.push(line.slice(line.startsWith('data: ') ? 6 : 5))
        } catch {
          return finish('stream_broken')
        }
        if (delta) {
          if (tFirst === null) {
            tFirst = new Date()
            ttftMs = Math.max(1, Math.round(performance.now() - t0))
            req.onFirstContent?.(ttftMs)
          }
          req.onContent?.(delta, acc.text)
        }
        if (acc.done) finish(null)
      }
      res.on('data', (chunk: string) => {
        if (settled) return
        buf += chunk
        let nl: number
        while (!settled && (nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl)
          buf = buf.slice(nl + 1)
          handleLine(line)
        }
      })
      res.on('end', () => {
        if (!settled && buf) handleLine(buf)
        finish(acc.done ? null : 'stream_broken')
      })
      res.on('error', () => finish('stream_broken'))
      res.on('close', () => finish(acc.done ? null : 'stream_broken'))
    })
    // socket timeout ของ agent ใช้ปิด socket ว่างเท่านั้น คำขอที่กำลังสตรีมคุมด้วย timer ด้านบน
    request.on('timeout', () => {})
    request.on('error', (e: NodeJS.ErrnoException) => {
      finish(httpStatus === null ? `connect: ${e.code ?? e.message}` : 'stream_broken')
    })
    request.end(payload)
  })
}

// ---------- 7.6 · ถอดค่า reply จาก JSON ที่ยังสตรีมไม่จบ ----------

const REPLY_KEY_RE = /"reply"\s*:\s*"/
const ESCAPES: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }

/** ส่วนของค่า reply ที่ถอดได้แน่นอนแล้ว (รองรับ \" \\ \n \uXXXX · ไม่คืน escape หรือ surrogate ที่ยังมาไม่ครบ) */
export function decodeReplyPrefix(text: string): string {
  const m = REPLY_KEY_RE.exec(text)
  if (!m) return ''
  let out = ''
  let i = m.index + m[0].length
  let closed = false
  while (i < text.length) {
    const ch = text[i]
    if (ch === '"') {
      closed = true
      break
    }
    if (ch !== '\\') {
      out += ch
      i++
      continue
    }
    const esc = text[i + 1]
    if (esc === undefined) break
    if (esc === 'u') {
      const hex = text.slice(i + 2, i + 6)
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break
      out += String.fromCharCode(parseInt(hex, 16))
      i += 6
    } else {
      out += ESCAPES[esc] ?? esc
      i += 2
    }
  }
  if (!closed && out) {
    const last = out.charCodeAt(out.length - 1)
    if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1)
  }
  return out
}

/** คืนเฉพาะตัวอักษรของ reply ที่เพิ่มขึ้นจากครั้งก่อน */
export class ReplyDecoder {
  private emitted = 0

  push(fullText: string): string {
    const reply = decodeReplyPrefix(fullText)
    if (reply.length <= this.emitted) return ''
    const delta = reply.slice(this.emitted)
    this.emitted = reply.length
    return delta
  }
}

/** ต่อท้าย items.reply_draft ทีละครั้งตามลำดับ · delta ที่มาระหว่างรอเขียนถูกรวมเป็นคำสั่งเดียว */
class DraftWriter {
  private buf = ''
  private running: Promise<void> | null = null

  constructor(private readonly itemId: string) {}

  append(text: string) {
    if (!text) return
    this.buf += text
    this.running ??= this.flush()
  }

  private async flush() {
    while (this.buf) {
      const text = this.buf
      this.buf = ''
      try {
        await pool.query(
          `UPDATE items SET reply_draft = reply_draft || $2 WHERE id = $1 AND status = 'PROCESSING'`,
          [this.itemId, text],
        )
      } catch (error) {
        report(`reply_draft ${this.itemId}`, error)
      }
    }
    this.running = null
  }

  async close() {
    while (this.running) await this.running
  }
}

// ---------- 7.3 · การส่งและลองซ้ำ (G5) ----------

function config() {
  const base = (process.env.AI_BASE_URL || 'http://nginx:8080').replace(/\/+$/, '')
  return {
    url: `${base}/v1/chat/completions`,
    apiKey: process.env.AI_API_KEY ?? '',
    model: process.env.AI_MODEL || 'triage',
  }
}

export function requestBody(job: Pick<Job, 'line' | 'customer_text'>, model: string) {
  return {
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      // โหมดจำลองส่งทั้งบรรทัดให้ mock อ่านส่วนนำ [[...]] · โหมด GPU ส่งข้อความลูกค้าตามที่เป็น
      { role: 'user', content: aiMode() === 'mock' ? job.line : job.customer_text },
    ],
    stream: true,
    temperature: 0,
    max_tokens: MAX_TOKENS,
    logprobs: true,
    top_logprobs: 1,
    stream_options: { include_usage: true },
  }
}

/** แยก X-Upstream ที่ NGINX ต่อด้วย ", " (ลองตัวถัดไป) หรือ " : " (internal redirect) */
export function upstreamAddresses(value: string | null): string[] {
  if (!value) return []
  return value.split(/\s*,\s*|\s+:\s+/).map((s) => s.trim()).filter(Boolean)
}

async function beginAttempt(itemId: string, n: number): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE items SET attempts = $2, reply_draft = '', ttft_ms = NULL
      WHERE id = $1 AND status = 'PROCESSING'`,
    [itemId, n],
  )
  return rowCount === 1
}

type FinalEvent = Extract<StreamEvent, { type: 'final' }>

/** UPSTREAM_STATS (7.5) · ล็อกแถวเรียงตามที่อยู่ กัน deadlock ระหว่าง slot ที่ได้ X-Upstream "a, b" กับ "b, a" */
async function recordUpstreams(c: PoolClient, r: StreamResult) {
  const addrs = upstreamAddresses(r.upstream)
  const results = new Map(addrs.map((addr, i) => [addr, i === addrs.length - 1 && r.completed]))
  for (const [addr, ok] of [...results].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    await c.query(ok
      ? `INSERT INTO upstream_stats (upstream, count, last_ok_at, last_result) VALUES ($1, 1, now(), 'ok')
         ON CONFLICT (upstream) DO UPDATE
           SET count = upstream_stats.count + 1, last_ok_at = now(), last_result = 'ok'`
      : `INSERT INTO upstream_stats (upstream, count, last_fail_at, last_result) VALUES ($1, 0, now(), 'fail')
         ON CONFLICT (upstream) DO UPDATE SET last_fail_at = now(), last_result = 'fail'`,
      [addr])
  }
}

async function finalizeOk(c: PoolClient, job: Job, n: number, r: StreamResult,
                          parsed: ParseResult & { ok: true }): Promise<FinalEvent> {
  const { answer, raw, note } = parsed
  const reply = parseJsonObject(r.text)?.reply ?? ''
  const status = decide(job.text_len, answer)
  await c.query(`
    UPDATE items SET status = $2, system_status = $2, answer = $3, raw = $4,
                     reply_text = $5, reply_draft = $5, ttft_ms = $6, error = $7, finished_at = now()
     WHERE id = $1 AND status = 'PROCESSING'`,
    [job.id, status, answer, raw, reply, r.ttftMs, note])
  return { type: 'final', status, ttft_ms: r.ttftMs, attempts: n, error: note }
}

/** last = null เมื่อไม่ได้ส่ง (คืนจาก restart ที่ attempts ครบ 3) → ใช้ error ของแถว ATTEMPTS ล่าสุด */
async function finalizeError(c: PoolClient, itemId: string, n: number,
                             last: StreamResult | null): Promise<FinalEvent | null> {
  const raw: Raw | null = last?.text ? { text: last.text, logprobs: [], completion_tokens: null } : null
  const { rows: [row] } = await c.query<{ error: string | null }>(`
    UPDATE items SET status = 'ERROR', system_status = 'ERROR', answer = NULL, raw = $2,
                     error = COALESCE($3, (SELECT a.error FROM attempts a WHERE a.item_id = $1
                                             ORDER BY a.n DESC LIMIT 1), 'failed'),
                     finished_at = now()
     WHERE id = $1 AND status = 'PROCESSING'
    RETURNING error`,
    [itemId, raw, last?.error ?? null])
  if (!row) return null
  return { type: 'final', status: 'ERROR' satisfies FinalStatus, ttft_ms: null, attempts: n, error: row.error }
}

/**
 * บันทึกผล 1 ความพยายามใน transaction เดียว: ATTEMPTS · X-Upstream/X-Request-Id · UPSTREAM_STATS
 * และสถานะสุดท้ายเมื่อสำเร็จหรือล้มเหลวครั้งที่ 3 · restart ตรงไหนก็ไม่มีผล 200 ที่บันทึกแล้วแต่รายการยังไม่จบ
 * คืน 'retry' = ส่งซ้ำได้ · null = รายการไม่อยู่ใน PROCESSING แล้ว (ถูก reset ระหว่างส่ง)
 */
async function settleAttempt(job: Job, n: number, r: StreamResult): Promise<FinalEvent | 'retry' | null> {
  return tx(async (c) => {
    const { rowCount } = await c.query(
      `UPDATE items SET last_upstream = $2, last_request_id = $3
        WHERE id = $1 AND status = 'PROCESSING'`,
      [job.id, r.upstream, r.requestId],
    )
    if (rowCount !== 1) return null
    await c.query(`
      INSERT INTO attempts (item_id, n, t_send, t_first, t_end, http_status, x_upstream, request_id, error)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [job.id, n, r.tSend, r.tFirst, r.tEnd, r.httpStatus, r.upstream, r.requestId, r.error])
    await recordUpstreams(c, r)
    if (r.ok && r.parsed?.ok) return finalizeOk(c, job, n, r, r.parsed)
    if (n >= MAX_ATTEMPTS) return finalizeError(c, job.id, n, r)
    return 'retry'
  })
}

/** ส่ง 1 รายการจนได้สถานะสุดท้าย · ลองซ้ำไม่ผ่าน pickNext() จึงคง seq เดิมและไม่กระทบลำดับ G4 */
export async function processItem(job: Job, timeoutMs = ATTEMPT_TIMEOUT_MS): Promise<void> {
  const { url, apiKey, model } = config()
  const body = requestBody(job, model)
  // คืนจาก restart หลังเริ่มความพยายามครั้งที่ 3 แล้ว (7.3) → ERROR โดยไม่ส่งครั้งที่ 4
  if (job.attempts >= MAX_ATTEMPTS) {
    const final = await tx((c) => finalizeError(c, job.id, job.attempts, null))
    if (final) publish(job.id, final)
    return
  }
  for (let n = job.attempts + 1; n <= MAX_ATTEMPTS; n++) {
    if (!(await beginAttempt(job.id, n))) return
    publish(job.id, { type: 'snapshot', reply_draft: '', status: 'PROCESSING', ttft_ms: null, attempts: n })
    const draft = new DraftWriter(job.id)
    const decoder = new ReplyDecoder()
    const result = await streamCompletion({
      url, apiKey, body, timeoutMs,
      headers: { 'X-Item-Id': job.id, 'X-Attempt': String(n) },
      onFirstContent: (ttft_ms) => publish(job.id, { type: 'ttft', ttft_ms }),
      onContent: (_delta, fullText) => {
        const text = decoder.push(fullText)
        if (!text) return
        publish(job.id, { type: 'delta', text })
        draft.append(text)
      },
    })
    await draft.close()
    const outcome = await settleAttempt(job, n, result)
    if (result.error) console.warn(`[dispatcher] item ${job.id} seq ${job.seq} attempt ${n}/${MAX_ATTEMPTS}: ${result.error}`)
    if (outcome !== 'retry') {
      if (outcome) publish(job.id, outcome) // หลัง COMMIT
      return
    }
    await sleep(RETRY_STEP_MS * n) // รายการยังเป็น PROCESSING และใช้ seq เดิม
  }
}

// ---------- background loop ----------

class Dispatcher {
  private running = false
  private active = 0
  private wakeUp: (() => void) | null = null
  // ชุดใหม่เข้าคิว (outbox) หรือ pause/resume (dispatcher) จาก route handler ปลุกให้หยิบทันที
  private readonly onBus = () => this.wake()

  constructor(readonly concurrency: number) {}

  start() {
    if (this.running) return this
    this.running = true
    bus.on('outbox', this.onBus)
    bus.on('dispatcher', this.onBus)
    void this.loop()
    console.log(`[dispatcher] started · ${this.concurrency} slots · AI_MODE=${aiMode()} · ${config().url}`)
    return this
  }

  stop() {
    this.running = false
    bus.off('outbox', this.onBus)
    bus.off('dispatcher', this.onBus)
    this.wake()
  }

  wake() {
    const fn = this.wakeUp
    this.wakeUp = null
    fn?.()
  }

  private idle(ms: number) {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => this.wake(), ms)
      this.wakeUp = () => {
        clearTimeout(timer)
        resolve()
      }
    })
  }

  private async loop() {
    while (this.running) {
      try {
        const n = await recoverInterrupted()
        if (n) console.log(`[dispatcher] requeued ${n} interrupted item(s)`)
        break
      } catch (error) {
        report('recover', error)
        await sleep(1000)
      }
    }
    // slot ว่างหยิบทีละรายการจนเต็ม DISPATCH_CONCURRENCY · ไม่มีงานหรือหยุดอยู่ → รอ 200 ms หรือจนถูกปลุก
    while (this.running) {
      try {
        while (this.running && this.active < this.concurrency) {
          const job = await pickNext()
          if (!job) break
          this.active++
          processItem(job)
            .catch((error) => report(`item ${job.id}`, error))
            .finally(() => {
              this.active--
              this.wake()
            })
        }
      } catch (error) {
        report('pick', error)
        await sleep(1000)
      }
      await this.idle(IDLE_MS)
    }
  }
}

const shared = globalThis as typeof globalThis & { triageDispatcher?: Dispatcher }

function concurrency(): number {
  const n = Number(process.env.DISPATCH_CONCURRENCY)
  return Number.isInteger(n) && n >= 1 ? Math.min(n, 64) : 8
}

/** เริ่มครั้งเดียวต่อ process (instrumentation.ts) */
export function startDispatcher() {
  shared.triageDispatcher ??= new Dispatcher(concurrency())
  return shared.triageDispatcher.start()
}

export function stopDispatcher() {
  shared.triageDispatcher?.stop()
  shared.triageDispatcher = undefined
}

/** ปลุกให้หยิบงานทันที เช่น หลังรับชุดใหม่หรือหลัง resume ผ่าน /api/test/dispatcher */
export function wakeDispatcher() {
  shared.triageDispatcher?.wake()
}
