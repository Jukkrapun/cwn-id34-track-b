import { afterEach, describe, expect, it } from 'vitest'
import {
  CSV_HEADER,
  alertColor,
  bangkokDate,
  bugMode,
  charLen,
  checkCapacity,
  codepoints,
  customerText,
  decide,
  okRate,
  okRateTenths,
  parseMockPrefix,
  reportCsv,
  reportRows,
  retryAfterSeconds,
  splitLines,
  textLength,
  validateBatch,
  validateOverride,
  type Answer,
  type RuleStatus,
} from '../lib/rules'
import { StreamAccumulator, categoryTokens, confPct, parseAnswer, type TokenLogprob } from '../lib/parse'

// จำลองผลของ mock-ai (DESIGN.md 8): ส่วนนำ หรือ ORDER · 90 · 120 เมื่อไม่มีส่วนนำ
function mockAnswer(line: string): Answer {
  const p = parseMockPrefix(line) ?? { category: 'ORDER', conf_pct: 90, reply_len: 120 }
  return { category: p.category, intent: 'x', conf_pct: p.conf_pct, reply_len: p.reply_len }
}

function statusOf(line: string, bug = false): RuleStatus {
  return decide(textLength(line, 'mock'), mockAnswer(line), bug)
}

function rows(prefix: string, n: number): string {
  return Array.from({ length: n }, (_, i) => `${prefix} ${String(i + 1).padStart(2, '0')}`).join('\n')
}

const prevBug = process.env.BUG_MODE
const prevMode = process.env.AI_MODE
afterEach(() => {
  process.env.BUG_MODE = prevBug
  process.env.AI_MODE = prevMode
  if (prevBug === undefined) delete process.env.BUG_MODE
  if (prevMode === undefined) delete process.env.AI_MODE
})

describe('R1 เรื่องเงิน (75)', () => {
  it.each([
    ['TC-R1-1', '[[REFUND:74:120]] refund please', 'WARN'],
    ['TC-R1-2', '[[REFUND:75:120]] refund please', 'ALERT'],
    ['TC-R1-3', '[[REFUND:76:120]] refund please', 'ALERT'],
    ['TC-R1-4', '[[CANCEL:75:120]] refund please', 'ALERT'],
    ['TC-R1-5', '[[PAYMENT:75:120]] refund please', 'ALERT'],
    ['US-07 cancel fee', '[[CANCEL:75:120]] cancel fee?', 'ALERT'],
    ['US-07 card declined', '[[PAYMENT:75:120]] card declined', 'ALERT'],
  ])('%s %s → %s', (_tc, line, want) => {
    expect(statusOf(line)).toBe(want)
  })

  it('L = 13 ตามตาราง', () => {
    expect(textLength('[[REFUND:74:120]] refund please', 'mock')).toBe(13)
  })
})

describe('R2 ไม่มั่นใจ (60)', () => {
  it.each([
    ['TC-R2-1', '[[ORDER:59:120]] where is it', 'WARN'],
    ['TC-R2-2', '[[ORDER:60:120]] where is it', 'OK'],
    ['TC-R2-3', '[[ORDER:61:120]] where is it', 'OK'],
  ])('%s %s → %s', (_tc, line, want) => {
    expect(statusOf(line)).toBe(want)
  })

  it('หมวดอื่นทั้ง 8 หมวดใช้ R2 · หมวดเงินไม่ใช้ R2', () => {
    for (const c of ['ACCOUNT', 'ORDER', 'CONTACT', 'INVOICE', 'FEEDBACK', 'DELIVERY', 'SHIPPING', 'SUBSCRIPTION']) {
      expect(decide(11, { category: c, intent: 'x', conf_pct: 59, reply_len: 120 }, false)).toBe('WARN')
      expect(decide(11, { category: c, intent: 'x', conf_pct: 60, reply_len: 120 }, false)).toBe('OK')
    }
    expect(decide(11, { category: 'REFUND', intent: 'x', conf_pct: 0, reply_len: 120 }, false)).toBe('WARN')
  })
})

describe('R3 คำตอบร่างสั้น (20)', () => {
  it.each([
    ['TC-R3-1', '[[ORDER:90:19]] where is it', 'WARN'],
    ['TC-R3-2', '[[ORDER:90:20]] where is it', 'OK'],
    ['TC-R3-3', '[[ORDER:90:21]] where is it', 'OK'],
  ])('%s %s → %s', (_tc, line, want) => {
    expect(statusOf(line)).toBe(want)
  })
})

describe('R4 ข้อความใช้ไม่ได้ (L 5 · หมวดนอก)', () => {
  it.each([
    ['TC-R4-1', 'help', 4, 'INVALID'],
    ['TC-R4-2', 'helps', 5, 'OK'],
    ['TC-R4-3', 'help!!', 6, 'OK'],
    ['TC-R4-4', '[[BILLING:90:120]] refund please', 13, 'INVALID'],
    ['TC-R4-5', '   help   ', 4, 'INVALID'],
    ['TC-R4-6', '[[REFUND:90:120]]  helps ', 5, 'ALERT'],
  ])('%s %j (L %i) → %s', (_tc, line, L, want) => {
    expect(textLength(line, 'mock')).toBe(L)
    expect(statusOf(line)).toBe(want)
  })

  it('หมวดนอก 11 หมวดเป็น INVALID ไม่ว่า L หรือ conf', () => {
    for (const c of ['BILLING', 'UNKNOWN', '', 'order']) {
      expect(decide(50, { category: c, intent: 'x', conf_pct: 100, reply_len: 300 }, false)).toBe('INVALID')
    }
  })
})

describe('G7 ลำดับสถานะ', () => {
  it.each([
    ['TC-PRI-1', '[[PAYMENT:90:10]] card declined', 'ALERT'],
    ['TC-PRI-2', '[[REFUND:90:120]] hi', 'INVALID'],
    ['TC-PRI-3', '[[ORDER:59:10]] where is it', 'WARN'],
    ['TC-PRI-4', '[[BILLING:10:5]] where is it', 'INVALID'],
  ])('%s %s → %s', (_tc, line, want) => {
    expect(statusOf(line)).toBe(want)
  })

  it('R1 WARN + R3 WARN ยังเป็น WARN', () => {
    expect(statusOf('[[REFUND:74:5]] refund please')).toBe('WARN')
  })
})

describe('ส่วนนำจำลองและการนับ code point', () => {
  it('ส่วนนำนับเฉพาะโหมด mock', () => {
    const line = '[[ORDER:90:120]] where is it'
    expect(customerText(line, 'mock')).toBe('where is it')
    expect(customerText(line, 'gpu')).toBe(line)
    expect(textLength(line, 'gpu')).toBe(codepoints(line))
  })

  it('ต้องมีช่องว่างตามหลังส่วนนำ และส่วนนำต้องอยู่ต้นบรรทัด', () => {
    expect(parseMockPrefix('[[ORDER:90:120]]where')).toBeNull()
    expect(parseMockPrefix(' [[ORDER:90:120]] where')).toBeNull()
    expect(parseMockPrefix('[[ORDER:90:120]] where')).toEqual({ category: 'ORDER', conf_pct: 90, reply_len: 120 })
  })

  it('ค่าเริ่มต้นของโหมดอ่านจาก AI_MODE', () => {
    process.env.AI_MODE = 'gpu'
    expect(textLength('[[ORDER:90:120]] hi')).toBe(19)
    process.env.AI_MODE = 'mock'
    expect(textLength('[[ORDER:90:120]] hi')).toBe(2)
  })

  it('code point ไม่ใช่ UTF-16 และไม่ใช่ grapheme', () => {
    expect(codepoints('👍🏽')).toBe(2)
    expect('👍🏽'.length).toBe(4)
    expect(codepoints('ก่')).toBe(2)
    expect(charLen('  หมวดผิดครับ  ')).toBe(11)
  })
})

describe('แยกบรรทัด', () => {
  it('CRLF · ตัดบรรทัดว่างท้ายสุด · คงบรรทัดว่างตรงกลาง', () => {
    expect(splitLines('a\r\nb\r\n')).toEqual(['a', 'b'])
    expect(splitLines('a\n\nb')).toEqual(['a', '', 'b'])
    expect(splitLines('a\n\n')).toEqual(['a'])
    expect(splitLines('')).toEqual([])
  })
})

describe('G1 ขนาดชุด', () => {
  const line = '[[ORDER:90:120]] order number'
  it('TC-G1-1 ว่าง → ปฏิเสธ', () => {
    const r = validateBatch('', false, 'mock')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.rule).toBe('G1')
    expect(validateBatch('\n', false, 'mock').ok).toBe(false)
  })
  it('TC-G1-2 29 → รับ', () => {
    const r = validateBatch(rows(line, 29), false, 'mock')
    expect(r.ok && r.lines.length).toBe(29)
  })
  it('TC-G1-3 30 → รับ (มี Enter ท้าย)', () => {
    const r = validateBatch(rows(line, 30) + '\n', false, 'mock')
    expect(r.ok && r.lines.length).toBe(30)
  })
  it('TC-G1-4 31 → ปฏิเสธทั้งชุด', () => {
    const r = validateBatch(rows(line, 31), false, 'mock')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.rule).toBe('G1')
  })
})

describe('G2 ขนาดข้อความ', () => {
  const L499 = '[[ORDER:90:120]] ' + 'a'.repeat(499)
  const L500 = '[[ORDER:90:120]] ' + 'a'.repeat(500)
  const L501 = '[[ORDER:90:120]] ' + 'a'.repeat(501)
  const ok = '[[ORDER:90:120]] where is it'
  const accepts = (t: string) => validateBatch(t, false, 'mock').ok

  it('TC-G2-1 L499 → รับ 2', () => {
    const r = validateBatch(`${L499}\n${ok}`, false, 'mock')
    expect(r.ok && r.lines.map((l) => l.L)).toEqual([499, 11])
  })
  it('TC-G2-2 L500 → รับ 2', () => expect(accepts(`${L500}\n${ok}`)).toBe(true))
  it('TC-G2-3 L501 → ปฏิเสธ', () => {
    const r = validateBatch(`${L501}\n${ok}`, false, 'mock')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.rule).toBe('G2')
  })
  it('TC-G2-4 บรรทัดว่างแทรก → ปฏิเสธ', () => expect(accepts('where is it\n\nhelps')).toBe(false))
  it('TC-G2-5 มีแต่ช่องว่าง → ปฏิเสธ', () => expect(accepts('where is it\n     \nhelps')).toBe(false))
  it('TC-G2-6 a×500 ไม่มีส่วนนำ → รับ', () => expect(accepts('a'.repeat(500))).toBe(true))
  it('TC-G2-7 ก่×250 → รับ', () => expect(accepts('ก่'.repeat(250))).toBe(true))
  it('TC-G2-8 ก่×250 + x → ปฏิเสธ', () => expect(accepts('ก่'.repeat(250) + 'x')).toBe(false))
  it('TC-G2-9 👍🏽×250 → รับ · +a → ปฏิเสธ', () => {
    expect(accepts('👍🏽'.repeat(250))).toBe(true)
    expect(accepts('👍🏽'.repeat(250) + 'a')).toBe(false)
  })
  it('ช่องว่างหัวท้ายไม่นับ', () => expect(accepts('  ' + 'a'.repeat(500) + '  ')).toBe(true))
  it('ส่วนนำอย่างเดียว → ข้อความลูกค้าว่าง → ปฏิเสธ', () => expect(accepts('[[ORDER:90:120]] ')).toBe(false))
  it('โหมด GPU นับส่วนนำด้วย', () => {
    expect(validateBatch(L500, false, 'gpu').ok).toBe(false)
    expect(validateBatch('[[ORDER:90:120]] ' + 'a'.repeat(483), false, 'gpu').ok).toBe(true)
  })
})

describe('G3 ชุดด่วน', () => {
  const line = '[[REFUND:90:120]] urgent refund'
  it.each([
    ['TC-G3-1', 4, true, true],
    ['TC-G3-2', 5, true, true],
    ['TC-G3-3', 6, true, false],
    ['TC-G3-4', 6, false, true],
  ])('%s %i บรรทัด urgent=%s → รับ %s', (_tc, n, urgent, want) => {
    const r = validateBatch(rows(line, n), urgent, 'mock')
    expect(r.ok).toBe(want)
    if (!r.ok) expect(r.rule).toBe('G3')
  })
})

describe('G6 เพดาน 429', () => {
  it.each([
    ['TC-G6-1', 180, 19, true, 0],
    ['TC-G6-2', 180, 20, true, 0],
    ['TC-G6-3', 200, 1, false, 60],
    ['TC-G6-5', 200, 30, false, 240],
    ['TC-G6-6', 200, 9, false, 120],
    ['P+n 208', 200, 8, false, 60],
    ['P+n 216', 200, 16, false, 120],
    ['P+n 217', 200, 17, false, 180],
  ])('%s P=%i n=%i → รับ %s', (_tc, P, n, want, retry) => {
    const r = checkCapacity(P, n, false, false)
    expect(r.ok).toBe(want)
    if (!r.ok) {
      expect(r.retryAfter).toBe(retry)
      expect(r.error).toContain(`${retry / 60} นาที`)
    }
  })

  it('TC-G6-4 ชุดด่วนรับเสมอ', () => {
    expect(checkCapacity(200, 5, true, false).ok).toBe(true)
    expect(checkCapacity(10_000, 5, true, true).ok).toBe(true)
  })

  it('Retry-After ขั้นต่ำ 60 และเป็นจำนวนเต็ม', () => {
    expect(retryAfterSeconds(180, 20)).toBe(60)
    expect(retryAfterSeconds(0, 0)).toBe(60)
    expect(retryAfterSeconds(200, 1)).toBe(60)
    expect(Number.isInteger(retryAfterSeconds(200, 29))).toBe(true)
  })
})

describe('G8 การแก้ผล', () => {
  it.each([
    ['TC-G8-1', 'too short', false],
    ['TC-G8-2', 'wrong cat!', true],
    ['TC-G8-3', 'wrong cat!!', true],
    ['TC-G8-4', '   too short   ', false],
    ['TC-G8-5', 'หมวดผิดครับ', true],
  ])('%s %j → รับ %s', (_tc, reason, want) => {
    expect(validateOverride('WARN', 'OK', reason).ok).toBe(want)
  })

  it('เก็บเหตุผลที่ตัดช่องว่างแล้ว', () => {
    const r = validateOverride('WARN', 'OK', '  wrong cat!  ')
    expect(r.ok && r.reason).toBe('wrong cat!')
  })

  it('แก้ได้เฉพาะ OK · WARN · ALERT · INVALID และเลือกสถานะใหม่จาก 4 ค่านี้', () => {
    for (const s of ['OK', 'WARN', 'ALERT', 'INVALID']) {
      expect(validateOverride(s, 'OK', 'wrong cat!').ok).toBe(true)
      expect(validateOverride('OK', s, 'wrong cat!').ok).toBe(true)
    }
    for (const s of ['ERROR', 'QUEUED', 'PROCESSING']) {
      expect(validateOverride(s, 'OK', 'wrong cat!').ok).toBe(false)
      expect(validateOverride('OK', s, 'wrong cat!').ok).toBe(false)
    }
  })
})

describe('G9 อัตราปกติ · G10 สีแดง', () => {
  it.each([
    ['TC-G9-1', 3, 2, 0, '60.0'],
    ['TC-G9-2', 2, 3, 0, '40.0'],
    ['TC-G9-3', 1, 15, 0, '6.3'],
    ['TC-G9-4', 2, 0, 1, '66.7'],
    ['TC-G9-5', 0, 0, 0, 'NA'],
    ['100%', 5, 0, 0, '100.0'],
    ['0%', 0, 4, 0, '0.0'],
  ])('%s OK %i WARN %i ALERT %i → %s', (_tc, ok, warn, alert, want) => {
    expect(okRate(ok, warn, alert)).toBe(want)
  })

  it.each([
    ['TC-G10-1', 88, 59, 599, '59.9', 'red'],
    ['TC-G10-2', 3, 2, 600, '60.0', 'none'],
    ['TC-G10-3', 89, 59, 601, '60.1', 'none'],
  ])('%s OK %i WARN %i → %i (%s) %s', (_tc, ok, warn, tenths, txt, color) => {
    expect(okRateTenths(ok, warn, 0)).toBe(tenths)
    expect(okRate(ok, warn, 0)).toBe(txt)
    expect(alertColor(okRateTenths(ok, warn, 0))).toBe(color)
  })

  it('NA ไม่แดง', () => expect(alertColor(null)).toBe('none'))

  it('ปัดครึ่งขึ้นทุกค่าตรงกับการคิดแบบจำนวนเต็มอ้างอิง', () => {
    for (let d = 1; d <= 300; d++) {
      for (let ok = 0; ok <= d; ok++) {
        const t = okRateTenths(ok, d - ok, 0)!
        // tenths คือค่าที่ 2·d·t ≤ 2000·ok + d < 2·d·(t+1)
        expect(2 * d * t <= 2000 * ok + d && 2000 * ok + d < 2 * d * (t + 1)).toBe(true)
      }
    }
  })

  it('TC-G9-6 23:59:30 และ 00:00:30 เวลาไทยอยู่คนละวัน', () => {
    expect(bangkokDate(new Date('2026-12-18T16:59:30.000Z'))).toBe('2026-12-18')
    expect(bangkokDate(new Date('2026-12-18T17:00:30.000Z'))).toBe('2026-12-19')
  })
})

describe('G11 CSV', () => {
  it('TC-G11-1 หลัง TC-G9-1', () => {
    const csv = reportCsv(reportRows('2026-12-18', { U1: { ok: 3, warn: 2, invalid: 2 } }))
    expect(csv.split('\n')).toEqual([
      CSV_HEADER,
      '2026-12-18,U1,7,3,2,0,2,0,60.0',
      '2026-12-18,U2,0,0,0,0,0,0,NA',
      '',
    ])
    expect(CSV_HEADER).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate')
  })

  it('total นับทุกสถานะสุดท้าย · ตรงกับ report-row', () => {
    const [u1] = reportRows('2026-12-18', { U1: { ok: 88, warn: 59, alert: 1, invalid: 2, error: 3 } })
    expect(u1.total).toBe(153)
    expect(u1.ok_rate).toBe(okRate(88, 59, 1))
    expect(u1.alert_color).toBe(alertColor(okRateTenths(88, 59, 1)))
  })
})

describe('BUG_MODE', () => {
  it('อ่านจาก process.env.BUG_MODE === "1" เท่านั้น', () => {
    process.env.BUG_MODE = '1'
    expect(bugMode()).toBe(true)
    for (const v of ['0', '', 'true', '01']) {
      process.env.BUG_MODE = v
      expect(bugMode()).toBe(false)
    }
    delete process.env.BUG_MODE
    expect(bugMode()).toBe(false)
  })

  it('บั๊ก 1 · R1 ที่ 75 พอดีกลายเป็น WARN · 74 และ 76 ไม่เปลี่ยน', () => {
    for (const c of ['REFUND', 'CANCEL', 'PAYMENT']) {
      expect(statusOf(`[[${c}:75:120]] refund please`, true)).toBe('WARN')
      expect(statusOf(`[[${c}:75:120]] refund please`, false)).toBe('ALERT')
    }
    expect(statusOf('[[REFUND:74:120]] refund please', true)).toBe('WARN')
    expect(statusOf('[[REFUND:76:120]] refund please', true)).toBe('ALERT')
  })

  it('บั๊ก 2 · R4 ที่ L 5 พอดีกลายเป็น INVALID · L 4 · L 6 · หมวดนอกไม่เปลี่ยน', () => {
    expect(statusOf('helps', true)).toBe('INVALID')
    expect(statusOf('[[REFUND:90:120]]  helps ', true)).toBe('INVALID')
    expect(statusOf('help', true)).toBe('INVALID')
    expect(statusOf('help!!', true)).toBe('OK')
    expect(statusOf('[[BILLING:90:120]] refund please', true)).toBe('INVALID')
  })

  it('บั๊ก 3 · G6 ที่ P + n = 200 กลายเป็น 429 (Retry-After 60) · 199 · 201 · ด่วนไม่เปลี่ยน', () => {
    const r = checkCapacity(180, 20, false, true)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.retryAfter).toBe(60)
    expect(checkCapacity(180, 19, false, true).ok).toBe(true)
    expect(checkCapacity(200, 1, false, true).ok).toBe(false)
    expect(checkCapacity(200, 5, true, true).ok).toBe(true)
  })

  it('ค่าเริ่มต้นของ decide และ checkCapacity อ่านจาก env', () => {
    const a = mockAnswer('[[REFUND:75:120]] refund please')
    process.env.BUG_MODE = '1'
    expect(decide(13, a)).toBe('WARN')
    expect(checkCapacity(180, 20, false).ok).toBe(false)
    process.env.BUG_MODE = '0'
    expect(decide(13, a)).toBe('ALERT')
    expect(checkCapacity(180, 20, false).ok).toBe(true)
  })

  it('กติกาอื่นไม่เปลี่ยนเมื่อเปิดบั๊ก', () => {
    for (const line of [
      '[[ORDER:59:120]] where is it', '[[ORDER:60:120]] where is it',
      '[[ORDER:90:19]] where is it', '[[ORDER:90:20]] where is it',
      '[[PAYMENT:90:10]] card declined', '[[REFUND:90:120]] hi',
    ]) {
      expect(statusOf(line, true)).toBe(statusOf(line, false))
    }
  })
})

// ---------- parse.ts ----------

// สร้างสตรีมแบบ mock-ai (DESIGN.md 8): token ของค่า category เป็น token เดียว logprob = ln((conf + 0.5) / 100)
function mockStream(category: string, conf: number, replyLen: number): string[] {
  const lp = conf < 100 ? Math.log((conf + 0.5) / 100) : 0
  const tok = (t: string, logprob = 0) => ({ token: t, logprob, top_logprobs: [] })
  const chunk = (content: string, toks: ReturnType<typeof tok>[]) =>
    JSON.stringify({ id: 'x', choices: [{ index: 0, delta: { content }, logprobs: { content: toks } }] })
  const out = [
    JSON.stringify({ id: 'x', choices: [{ index: 0, delta: { role: 'assistant', content: '' }, logprobs: null }] }),
    chunk('{"category": "', [tok('{"'), tok('category'), tok('":'), tok(' "')]),
    chunk(category, [tok(category, lp)]),
    chunk('", "intent": "', [tok('",'), tok(' "'), tok('intent'), tok('":'), tok(' "')]),
    chunk('get_refund', [tok('get'), tok('_ref'), tok('und')]),
    chunk('", "reply": "', [tok('",'), tok(' "'), tok('reply'), tok('":'), tok(' "')]),
  ]
  for (let i = 0; i < replyLen; i += 10) {
    const s = 'x'.repeat(Math.min(10, replyLen - i))
    out.push(chunk(s, [tok(s)]))
  }
  out.push(chunk('"}', [tok('"}')]))
  out.push(JSON.stringify({ id: 'x', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }))
  out.push(JSON.stringify({ id: 'x', choices: [], usage: { prompt_tokens: 1, completion_tokens: 7, total_tokens: 8 } }))
  out.push('[DONE]')
  return out
}

describe('parse · conf_pct จาก logprobs', () => {
  it('logprob ของ mock ให้ conf_pct ตรงทุกค่า 0–100', () => {
    for (let conf = 0; conf <= 100; conf++) {
      const acc = new StreamAccumulator()
      for (const p of mockStream('REFUND', conf, 120)) acc.push(p)
      expect(acc.done).toBe(true)
      const r = acc.result()
      expect(r.ok).toBe(true)
      if (r.ok) {
        expect(r.answer).toEqual({ category: 'REFUND', intent: 'get_refund', conf_pct: conf, reply_len: 120 })
        expect(r.raw.logprobs.map((t) => t.token)).toEqual(['REFUND'])
        expect(r.raw.completion_tokens).toBe(7)
      }
    }
  })

  it('ค่า category ที่แตกหลาย token รวม logprob ทุก token ที่ซ้อนกับค่า', () => {
    const text = '{"category": "REFUND", "intent": "get_refund", "reply": "ok"}'
    const tokens: TokenLogprob[] = [
      { token: '{"category": "', logprob: -5 },
      { token: 'REF', logprob: Math.log(0.9) },
      { token: 'UND', logprob: Math.log(0.5) },
      { token: '", "intent": "get_refund", "reply": "ok"}', logprob: -7 },
    ]
    expect(categoryTokens(text, tokens).map((t) => t.token)).toEqual(['REF', 'UND'])
    const r = parseAnswer(text, tokens)
    expect(r.ok && r.answer.conf_pct).toBe(45)
  })

  it('token ที่คร่อมขอบค่า category ถูกนับ · token ที่ไม่ซ้อนไม่ถูกนับ', () => {
    const text = '{"category":"ORDER","intent":"track_order","reply":"x"}'
    const tokens: TokenLogprob[] = [
      { token: '{"category":"', logprob: -9 },
      { token: 'ORD', logprob: 0 },
      { token: 'ER",', logprob: Math.log(0.6) },
      { token: '"intent":"track_order","reply":"x"}', logprob: -9 },
    ]
    const r = parseAnswer(text, tokens)
    expect(r.ok && r.answer.conf_pct).toBe(60)
  })

  it('ปกติค่า category · intent · reply_len แบบ code point หลัง trim', () => {
    const text = 'noise {"category": " refund ", "intent": " Get_Refund ", "reply": "  ขอบคุณ 👍🏽  "} tail'
    const r = parseAnswer(text, [{ token: text, logprob: 0 }])
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.answer.category).toBe('REFUND')
      expect(r.answer.intent).toBe('get_refund')
      expect(r.answer.reply_len).toBe(codepoints('ขอบคุณ 👍🏽'))
      expect(r.answer.conf_pct).toBe(100)
    }
  })

  it('ไม่มี logprobs → conf_pct 0 พร้อม note', () => {
    const r = parseAnswer('{"category": "ORDER", "intent": "track_order", "reply": "hello there friend!!"}', [])
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.answer.conf_pct).toBe(0)
      expect(r.note).not.toBeNull()
    }
  })

  it('หมวดนอกรายการไม่ใช่ความล้มเหลว (เข้า R4)', () => {
    const r = parseAnswer('{"category": "BILLING", "intent": "unknown", "reply": "xxxxxxxxxxxxxxxxxxxxxxxx"}', [])
    expect(r.ok).toBe(true)
    if (r.ok) expect(decide(13, r.answer, false)).toBe('INVALID')
  })

  it.each([
    ['ไม่ใช่ JSON', 'hello'],
    ['JSON พัง', '{"category": "ORDER", "intent": '],
    ['ขาด reply', '{"category": "ORDER", "intent": "track_order"}'],
    ['category ไม่ใช่ string', '{"category": 1, "intent": "a", "reply": "b"}'],
    ['} มาก่อน {', '} {"category": "ORDER"'],
  ])('%s → unparseable_json', (_n, text) => {
    const r = parseAnswer(text, [])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toBe('unparseable_json')
  })

  it('confPct จำกัด 0–100', () => {
    expect(confPct([{ token: 'a', logprob: 0.5 }])).toBe(100)
    expect(confPct([{ token: 'a', logprob: -1000 }])).toBe(0)
    expect(confPct([{ token: 'a', logprob: Number.NaN }])).toBe(0)
  })

  it('push คืน delta ของ chunk', () => {
    const acc = new StreamAccumulator()
    const deltas = mockStream('ORDER', 90, 25).map((p) => acc.push(p))
    expect(deltas.join('')).toBe(acc.text)
    expect(deltas.filter((d) => /^x+$/.test(d))).toEqual(['xxxxxxxxxx', 'xxxxxxxxxx', 'xxxxx'])
  })
})
