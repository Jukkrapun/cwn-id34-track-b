// unit tests ของ Dispatcher ที่ไม่ต้องใช้ฐานข้อมูล · รันด้วย `cd web && npx vitest run dispatcher`
// ทดสอบรวมกับ PostgreSQL + NGINX + mock-ai อยู่ที่ dispatcher/integration.ts

import { existsSync, readFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  ReplyDecoder, SYSTEM_PROMPT, decodeReplyPrefix, requestBody, streamCompletion, upstreamAddresses,
} from './index'

const PROMPT_MD = new URL('../../ai/prompt.md', import.meta.url)

describe('system prompt', () => {
  it.skipIf(!existsSync(PROMPT_MD))('ตรงกับ code block แรกใต้ "## System prompt" ใน ai/prompt.md', () => {
    const md = readFileSync(PROMPT_MD, 'utf8')
    const block = /## System prompt\s*\n+```text\n([\s\S]*?)\n```/.exec(md)
    expect(block?.[1]).toBe(SYSTEM_PROMPT)
  })
})

describe('requestBody (DESIGN 6.1)', () => {
  it('stream · temperature 0 · max_tokens 256 · logprobs · top_logprobs 1 · include_usage', () => {
    const body = requestBody({ line: '[[ORDER:90:120]] where is it', customer_text: 'where is it' }, 'triage')
    expect(body).toMatchObject({
      model: 'triage', stream: true, temperature: 0, max_tokens: 256,
      logprobs: true, top_logprobs: 1, stream_options: { include_usage: true },
    })
    expect(body.messages[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT })
  })

  it('โหมดจำลองส่งทั้งบรรทัด · โหมด GPU ส่งข้อความลูกค้า', () => {
    const job = { line: '[[ORDER:90:120]] where is it', customer_text: 'where is it' }
    const old = process.env.AI_MODE
    try {
      process.env.AI_MODE = 'mock'
      expect(requestBody(job, 'triage').messages[1].content).toBe(job.line)
      process.env.AI_MODE = 'gpu'
      expect(requestBody(job, 'triage').messages[1].content).toBe(job.customer_text)
    } finally {
      process.env.AI_MODE = old
    }
  })
})

describe('decodeReplyPrefix / ReplyDecoder (DESIGN 7.6)', () => {
  it('ยังไม่ถึงค่า reply → ว่าง', () => {
    expect(decodeReplyPrefix('{"category": "ORDER", "intent": "x", "reply')).toBe('')
    expect(decodeReplyPrefix('{"category": "ORDER", "intent": "x", "reply": ')).toBe('')
  })

  it('ถอด escape และหยุดที่เครื่องหมายคำพูดปิด', () => {
    const text = String.raw`{"category": "A", "intent": "b", "reply": "Hi \"you\"\\ \nก\/ok"}`
    expect(decodeReplyPrefix(text)).toBe('Hi "you"\\ \nก/ok')
  })

  it('escape ที่ยังมาไม่ครบไม่ถูกคืน', () => {
    expect(decodeReplyPrefix('{"reply": "ab\\')).toBe('ab')
    expect(decodeReplyPrefix('{"reply": "ab\\u0e')).toBe('ab')
    expect(decodeReplyPrefix('{"reply": "ab\\u0e01')).toBe('abก')
  })

  it('surrogate pair ไม่ถูกแยกครึ่ง', () => {
    expect(decodeReplyPrefix('{"reply": "a\\ud83d')).toBe('a')
    expect(decodeReplyPrefix('{"reply": "a\\ud83d\\ude00')).toBe('a😀')
  })

  it('ส่งเฉพาะส่วนที่เพิ่มขึ้น รวมกันได้ reply เต็ม', () => {
    const full = '{"category": "ORDER", "intent": "track_order", "reply": "Sure \\u0e01\\"x\\" done"}'
    const d = new ReplyDecoder()
    let out = ''
    let pieces = 0
    for (let i = 1; i <= full.length; i++) {
      const delta = d.push(full.slice(0, i))
      if (delta) pieces++
      out += delta
    }
    expect(out).toBe(JSON.parse(full).reply)
    expect(pieces).toBeGreaterThan(3)
  })
})

describe('upstreamAddresses (DESIGN 7.5)', () => {
  it('แยกที่อยู่ที่ NGINX ลองซ้ำ', () => {
    expect(upstreamAddresses(null)).toEqual([])
    expect(upstreamAddresses('172.18.0.4:8001')).toEqual(['172.18.0.4:8001'])
    expect(upstreamAddresses('172.18.0.5:8002, 172.18.0.4:8001')).toEqual(['172.18.0.5:8002', '172.18.0.4:8001'])
    expect(upstreamAddresses('10.0.0.1:8001 : 10.0.0.2:8002')).toEqual(['10.0.0.1:8001', '10.0.0.2:8002'])
  })
})

// ---------- streamCompletion กับ server จำลองในเครื่อง ----------

type Behaviour = 'ok' | 'http500' | 'hang' | 'broken' | 'badjson' | 'nodone'

const seen: http.IncomingHttpHeaders[] = []
let base = ''
const server = http.createServer((req, res) => {
  seen.push(req.headers)
  req.resume()
  const mode = (req.url ?? '').slice(1) as Behaviour
  if (mode === 'http500') {
    res.writeHead(500, { 'X-Upstream': '10.0.0.1:8001', 'X-Request-Id': 'f'.repeat(32) })
    return res.end('{"detail":"Simulated upstream failure"}')
  }
  if (mode === 'hang') return
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'X-Upstream': '10.0.0.2:8002, 10.0.0.1:8001',
    'X-Request-Id': 'a'.repeat(32),
  })
  const chunk = (content: string, logprob = 0) =>
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, logprobs: { content: [{ token: content, logprob }] } }] })}\n\n`
  const parts = mode === 'badjson'
    ? [chunk('Sorry, I cannot')]
    : [chunk('{"category": "'), chunk('REFUND', Math.log(0.755)), chunk('", "intent": "get_refund", "reply": "'),
      chunk('xxxxxxxxxx'), chunk('xxxxxxxxxx'), chunk('"}')]
  res.write('data: {"choices":[{"index":0,"delta":{"role":"assistant","content":""},"logprobs":null}]}\n\n')
  let i = 0
  const tick = setInterval(() => {
    if (mode === 'broken' && i === 2) {
      clearInterval(tick)
      return res.destroy()
    }
    if (i < parts.length) {
      // แบ่งบรรทัดข้าม TCP chunk เพื่อทดสอบการต่อบรรทัด
      const p = parts[i++]
      res.write(p.slice(0, 7))
      res.write(p.slice(7))
      return
    }
    clearInterval(tick)
    res.write('data: {"choices":[],"usage":{"prompt_tokens":9,"completion_tokens":6,"total_tokens":15}}\n\n')
    if (mode !== 'nodone') res.write('data: [DONE]\n\n')
    res.end()
  }, 20)
})

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.closeAllConnections()
  server.close()
})

const call = (mode: Behaviour, extra: Partial<Parameters<typeof streamCompletion>[0]> = {}) =>
  streamCompletion({
    url: `${base}/${mode}`, apiKey: 'k-123', body: { model: 'triage' },
    headers: { 'X-Item-Id': 'item-1', 'X-Attempt': '2' }, ...extra,
  })

describe('streamCompletion (DESIGN 6.2–6.3)', () => {
  it('สำเร็จ: Bearer key · X-Attempt · ttft · X-Upstream/X-Request-Id · answer', async () => {
    const deltas: string[] = []
    let ttft = 0
    const r = await call('ok', { onContent: (d) => deltas.push(d), onFirstContent: (ms) => (ttft = ms) })
    const h = seen.at(-1)!
    expect(h.authorization).toBe('Bearer k-123')
    expect(h['x-attempt']).toBe('2')
    expect(h['x-item-id']).toBe('item-1')
    expect(h.accept).toBe('text/event-stream')
    expect(r).toMatchObject({
      ok: true, error: null, httpStatus: 200, completed: true,
      upstream: '10.0.0.2:8002, 10.0.0.1:8001', requestId: 'a'.repeat(32),
    })
    expect(Number.isInteger(r.ttftMs) && r.ttftMs! > 0).toBe(true)
    expect(ttft).toBe(r.ttftMs)
    expect(r.tFirst).not.toBeNull()
    expect(deltas).toHaveLength(6)
    expect(r.parsed).toMatchObject({
      ok: true,
      answer: { category: 'REFUND', intent: 'get_refund', conf_pct: 75, reply_len: 20 },
      raw: { completion_tokens: 6 },
    })
  })

  it('HTTP 500 → http_500 พร้อม X-Upstream', async () => {
    const r = await call('http500')
    expect(r).toMatchObject({ ok: false, error: 'http_500', httpStatus: 500, completed: false, upstream: '10.0.0.1:8001' })
  })

  it('ไม่ได้ [DONE] ภายในเวลา → timeout', async () => {
    const t = Date.now()
    const r = await call('hang', { timeoutMs: 300 })
    expect(r.error).toBe('timeout')
    expect(Date.now() - t).toBeLessThan(2000)
  })

  it('การเชื่อมต่อปิดก่อน [DONE] → stream_broken', async () => {
    expect((await call('broken')).error).toBe('stream_broken')
    expect((await call('nodone')).error).toBe('stream_broken')
  })

  it('ข้อความเต็มไม่เป็น JSON → unparseable_json (สตรีมจบปกติ)', async () => {
    const r = await call('badjson')
    expect(r).toMatchObject({ ok: false, error: 'unparseable_json', completed: true, text: 'Sorry, I cannot' })
  })

  it('เชื่อมต่อไม่ได้ → connect: …', async () => {
    const r = await streamCompletion({ url: 'http://127.0.0.1:1/v1/chat/completions', apiKey: 'k', body: {} })
    expect(r.error).toMatch(/^connect: /)
    expect(r.httpStatus).toBeNull()
  })
})
