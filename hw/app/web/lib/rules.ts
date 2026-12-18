// กติกาทั้งหมดของ SupportTriage (R1–R4 · G1–G3 · G6–G11) อยู่ที่ไฟล์นี้ที่เดียว
// ใช้ชุดเดียวทั้ง AI_MODE=mock และ AI_MODE=gpu · ค่าขอบที่เป็นทศนิยมเทียบด้วยจำนวนเต็มเสมอ
// ไม่ import อะไรจากฝั่งเซิร์ฟเวอร์ จึงเรียกจาก route handler · Dispatcher · unit test ได้เหมือนกัน

export const CATEGORIES = [
  'ACCOUNT', 'ORDER', 'REFUND', 'CONTACT', 'INVOICE', 'PAYMENT',
  'FEEDBACK', 'DELIVERY', 'SHIPPING', 'SUBSCRIPTION', 'CANCEL',
] as const
export type Category = (typeof CATEGORIES)[number]

const CATEGORY_SET: ReadonlySet<string> = new Set(CATEGORIES)
export const MONEY_CATEGORIES: ReadonlySet<string> = new Set(['CANCEL', 'REFUND', 'PAYMENT'])

export const R1_ALERT_CONF = 75
export const R2_MIN_CONF = 60
export const R3_MIN_REPLY_LEN = 20
export const R4_MIN_L = 5

export const G1_MAX_LINES = 30
export const G2_MAX_CHARS = 500
export const G3_MAX_URGENT = 5
export const G6_PENDING_CAP = 200
export const G6_ITEMS_PER_MINUTE = 8
export const G8_MIN_REASON = 10
export const G10_RED_BELOW_TENTHS = 600

export type RuleStatus = 'OK' | 'WARN' | 'ALERT' | 'INVALID'
export type FinalStatus = RuleStatus | 'ERROR'
export type ItemStatus = 'QUEUED' | 'PROCESSING' | FinalStatus
export type AiMode = 'mock' | 'gpu'

export const FINAL_STATUSES: readonly FinalStatus[] = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR']
export const OVERRIDE_STATUSES: readonly RuleStatus[] = ['OK', 'WARN', 'ALERT', 'INVALID']

const RANK: Record<RuleStatus, number> = { OK: 0, WARN: 1, ALERT: 2, INVALID: 3 }

export interface Answer {
  category: string
  intent: string
  conf_pct: number
  reply_len: number
}

export function bugMode(): boolean {
  return process.env.BUG_MODE === '1'
}

export function aiMode(): AiMode {
  return process.env.AI_MODE === 'gpu' ? 'gpu' : 'mock'
}

export function isCategory(c: string): c is Category {
  return CATEGORY_SET.has(c)
}

// ---------- การนับตัวอักษร ----------

/** จำนวน Unicode code point (ไม่ใช่ UTF-16 code unit และไม่ใช่ grapheme) */
export function codepoints(s: string): number {
  let n = 0
  for (const _ of s) n++
  return n
}

/** จำนวนตัวอักษรหลังตัดช่องว่างหัวท้าย */
export function charLen(s: string): number {
  return codepoints(s.trim())
}

// ---------- ส่วนนำจำลอง ----------

/** regex เดียวกับ mock-ai: ส่วนนำ + ช่องว่าง 1 ตัวที่ต้นบรรทัด */
export const MOCK_PREFIX_RE = /^\[\[([A-Z_]+):(\d{1,3}):(\d{1,4})\]\] /

export interface MockPrefix {
  category: string
  conf_pct: number
  reply_len: number
}

export function parseMockPrefix(line: string): MockPrefix | null {
  const m = MOCK_PREFIX_RE.exec(line)
  if (!m) return null
  return { category: m[1], conf_pct: Number(m[2]), reply_len: Number(m[3]) }
}

/** ข้อความลูกค้า: ตัดส่วนนำจำลองออกในโหมดจำลอง · โหมด GPU ใช้ทั้งบรรทัด (ยังไม่ตัดช่องว่าง) */
export function customerText(line: string, mode: AiMode = aiMode()): string {
  if (mode !== 'mock') return line
  const m = MOCK_PREFIX_RE.exec(line)
  return m ? line.slice(m[0].length) : line
}

/** L = จำนวน code point ของข้อความลูกค้าหลังตัดช่องว่างหัวท้าย */
export function textLength(line: string, mode: AiMode = aiMode()): number {
  return charLen(customerText(line, mode))
}

// ---------- R1–R4 · G7 ----------

export function decide(L: number, a: Answer, bug: boolean = bugMode()): RuleStatus {
  const hits: RuleStatus[] = ['OK']
  const known = isCategory(a.category)
  if (L < (bug ? R4_MIN_L + 1 : R4_MIN_L) || !known) hits.push('INVALID')
  if (MONEY_CATEGORIES.has(a.category)) {
    const alert = bug ? a.conf_pct > R1_ALERT_CONF : a.conf_pct >= R1_ALERT_CONF
    hits.push(alert ? 'ALERT' : 'WARN')
  } else if (known && a.conf_pct < R2_MIN_CONF) {
    hits.push('WARN')
  }
  if (a.reply_len < R3_MIN_REPLY_LEN) hits.push('WARN')
  return hits.reduce((x, y) => (RANK[y] > RANK[x] ? y : x))
}

/** G7 · สถานะที่สำคัญที่สุดจากหลายกติกา */
export function worst(statuses: readonly RuleStatus[]): RuleStatus {
  return statuses.reduce<RuleStatus>((x, y) => (RANK[y] > RANK[x] ? y : x), 'OK')
}

// ---------- แยกบรรทัด · G1–G3 ----------

/** \r\n → \n · ตัดบรรทัดว่างท้ายสุด · บรรทัดว่างที่อยู่ระหว่างบรรทัดอื่นยังนับ */
export function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

export interface BatchLine {
  idx: number
  text: string
  L: number
}

export type BatchCheck =
  | { ok: true; lines: BatchLine[] }
  | { ok: false; rule: 'G1' | 'G2' | 'G3'; error: string }

export function validateBatch(
  text: string,
  urgent: boolean,
  mode: AiMode = aiMode(),
): BatchCheck {
  const raw = splitLines(text)
  if (raw.length < 1) {
    return { ok: false, rule: 'G1', error: 'ต้องมีอย่างน้อย 1 รายการ' }
  }
  if (raw.length > G1_MAX_LINES) {
    return {
      ok: false, rule: 'G1',
      error: `ส่งได้ชุดละไม่เกิน ${G1_MAX_LINES} รายการ (ส่งมา ${raw.length} รายการ)`,
    }
  }
  if (urgent && raw.length > G3_MAX_URGENT) {
    return {
      ok: false, rule: 'G3',
      error: `ชุดด่วนมีได้ไม่เกิน ${G3_MAX_URGENT} รายการ (ส่งมา ${raw.length} รายการ)`,
    }
  }
  const lines: BatchLine[] = []
  for (let i = 0; i < raw.length; i++) {
    const L = textLength(raw[i], mode)
    if (L < 1) {
      return { ok: false, rule: 'G2', error: `บรรทัดที่ ${i + 1} ว่าง ต้องมีข้อความ 1–${G2_MAX_CHARS} ตัวอักษร` }
    }
    if (L > G2_MAX_CHARS) {
      return {
        ok: false, rule: 'G2',
        error: `บรรทัดที่ ${i + 1} ยาว ${L} ตัวอักษร เกิน ${G2_MAX_CHARS} ตัวอักษร`,
      }
    }
    lines.push({ idx: i + 1, text: raw[i], L })
  }
  return { ok: true, lines }
}

// ---------- G6 ----------

/** Retry-After (วินาที) = max(60, ⌈(P + n − 200) ÷ 8⌉ × 60) */
export function retryAfterSeconds(pending: number, n: number): number {
  const over = pending + n - G6_PENDING_CAP
  const minutes = over > 0 ? Math.floor((over + G6_ITEMS_PER_MINUTE - 1) / G6_ITEMS_PER_MINUTE) : 0
  return Math.max(60, minutes * 60)
}

export type CapacityCheck =
  | { ok: true }
  | { ok: false; retryAfter: number; error: string }

/** ชุดด่วนไม่ถูกนับใน P และไม่ถูกปฏิเสธ · ชุดปกติรับเมื่อ P + n ≤ 200 */
export function checkCapacity(
  pending: number,
  n: number,
  urgent: boolean,
  bug: boolean = bugMode(),
): CapacityCheck {
  if (urgent) return { ok: true }
  const total = pending + n
  const accept = bug ? total < G6_PENDING_CAP : total <= G6_PENDING_CAP
  if (accept) return { ok: true }
  const retryAfter = retryAfterSeconds(pending, n)
  return { ok: false, retryAfter, error: `คิวเต็ม ลองใหม่อีก ${retryAfter / 60} นาที` }
}

// ---------- G8 ----------

export type OverrideCheck = { ok: true; reason: string } | { ok: false; error: string }

export function validateOverride(
  currentStatus: string,
  newStatus: string,
  reason: string,
): OverrideCheck {
  if (!(OVERRIDE_STATUSES as readonly string[]).includes(currentStatus)) {
    return { ok: false, error: `แก้ได้เฉพาะรายการที่มีสถานะ ${OVERRIDE_STATUSES.join(' · ')}` }
  }
  if (!(OVERRIDE_STATUSES as readonly string[]).includes(newStatus)) {
    return { ok: false, error: `สถานะใหม่ต้องเป็น ${OVERRIDE_STATUSES.join(' · ')}` }
  }
  const trimmed = (reason ?? '').trim()
  if (codepoints(trimmed) < G8_MIN_REASON) {
    return { ok: false, error: `เหตุผลต้องยาวอย่างน้อย ${G8_MIN_REASON} ตัวอักษร` }
  }
  return { ok: true, reason: trimmed }
}

// ---------- G9 · G10 ----------

/** อัตราปกติเป็นหน่วย 0.1% ปัดครึ่งขึ้นด้วยจำนวนเต็ม · ตัวหารเป็น 0 → null */
export function okRateTenths(ok: number, warn: number, alert: number): number | null {
  const d = ok + warn + alert
  if (d === 0) return null
  return Math.floor((2000 * ok + d) / (2 * d))
}

export function formatTenths(tenths: number | null): string {
  if (tenths === null) return 'NA'
  return `${Math.floor(tenths / 10)}.${tenths % 10}`
}

export function okRate(ok: number, warn: number, alert: number): string {
  return formatTenths(okRateTenths(ok, warn, alert))
}

export function alertColor(tenths: number | null): 'red' | 'none' {
  return tenths !== null && tenths < G10_RED_BELOW_TENTHS ? 'red' : 'none'
}

// ---------- วันตาม Asia/Bangkok ----------

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000

/** วันที่ `YYYY-MM-DD` ตามเวลา Asia/Bangkok (UTC+7 ไม่มีเวลาออมแสง) */
export function bangkokDate(d: Date = new Date()): string {
  return new Date(d.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10)
}

// ---------- G11 ----------

export const UNITS = ['U1', 'U2'] as const
export type Unit = (typeof UNITS)[number]

export interface StatusCounts {
  ok: number
  warn: number
  alert: number
  invalid: number
  error: number
}

export interface ReportRow extends StatusCounts {
  date: string
  unit: Unit
  total: number
  ok_rate: string
  ok_rate_tenths: number | null
  alert_color: 'red' | 'none'
}

export const CSV_HEADER = 'date,unit,total,ok,warn,alert,invalid,error,ok_rate'

export function reportRow(date: string, unit: Unit, c: Partial<StatusCounts> = {}): ReportRow {
  const ok = c.ok ?? 0
  const warn = c.warn ?? 0
  const alert = c.alert ?? 0
  const invalid = c.invalid ?? 0
  const error = c.error ?? 0
  const tenths = okRateTenths(ok, warn, alert)
  return {
    date, unit,
    total: ok + warn + alert + invalid + error,
    ok, warn, alert, invalid, error,
    ok_rate: formatTenths(tenths),
    ok_rate_tenths: tenths,
    alert_color: alertColor(tenths),
  }
}

/** แถว U1 · U2 เสมอ (ค่า 0 เมื่อไม่มีรายการ) */
export function reportRows(
  date: string,
  byUnit: Partial<Record<string, Partial<StatusCounts>>>,
): ReportRow[] {
  return UNITS.map((u) => reportRow(date, u, byUnit[u] ?? {}))
}

export function reportCsv(rows: readonly ReportRow[]): string {
  const body = rows.map((r) =>
    [r.date, r.unit, r.total, r.ok, r.warn, r.alert, r.invalid, r.error, r.ok_rate].join(','),
  )
  return [CSV_HEADER, ...body].join('\n') + '\n'
}
