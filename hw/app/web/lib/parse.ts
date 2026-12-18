// แปลงคำตอบของโมเดล (สตรีมแบบ OpenAI-compatible) เป็น answer ตาม DESIGN.md 6.4
// conf_pct = ⌊exp(ผลรวม logprob ของ token ที่ประกอบเป็นค่าของช่อง category) × 100⌋ จำกัด 0–100

import { codepoints, type Answer } from './rules'

export interface TokenLogprob {
  token: string
  logprob: number
}

export interface Raw {
  text: string
  logprobs: TokenLogprob[]
  completion_tokens: number | null
}

export type ParseResult =
  | { ok: true; answer: Answer; raw: Raw; note: string | null }
  | { ok: false; error: 'unparseable_json'; raw: Raw }

const CATEGORY_VALUE_RE = /"category"\s*:\s*"([^"]*)"/

/** ตัดจาก `{` ตัวแรกถึง `}` ตัวสุดท้ายแล้ว JSON.parse · ต้องมี category · intent · reply เป็น string */
export function parseJsonObject(text: string): { category: string; intent: string; reply: string } | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) return null
  let obj: unknown
  try {
    obj = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return null
  const o = obj as Record<string, unknown>
  if (typeof o.category !== 'string' || typeof o.intent !== 'string' || typeof o.reply !== 'string') {
    return null
  }
  return { category: o.category, intent: o.intent, reply: o.reply }
}

/** ช่วงตัวอักษร [start, end) ของค่า category ในข้อความเต็ม (ไม่รวมเครื่องหมายคำพูด) */
export function categorySpan(text: string): [number, number] | null {
  const m = CATEGORY_VALUE_RE.exec(text)
  if (!m) return null
  const end = m.index + m[0].length - 1
  return [end - m[1].length, end]
}

/** token ที่ช่วงตัวอักษรซ้อนกับช่วงของค่า category ตามลำดับ */
export function categoryTokens(text: string, tokens: readonly TokenLogprob[]): TokenLogprob[] {
  const span = categorySpan(text)
  if (!span) return []
  const [vs, ve] = span
  const out: TokenLogprob[] = []
  let pos = 0
  for (const t of tokens) {
    const ts = pos
    const te = pos + t.token.length
    pos = te
    if (ts < ve && te > vs) out.push({ token: t.token, logprob: t.logprob })
    if (ts >= ve) break
  }
  return out
}

export function confPct(tokens: readonly TokenLogprob[]): number {
  let sum = 0
  for (const t of tokens) sum += t.logprob
  const pct = Math.floor(Math.exp(sum) * 100)
  if (!Number.isFinite(pct) || pct < 0) return 0
  return pct > 100 ? 100 : pct
}

export function parseAnswer(
  text: string,
  tokens: readonly TokenLogprob[],
  completionTokens: number | null = null,
): ParseResult {
  const obj = parseJsonObject(text)
  if (!obj) {
    return { ok: false, error: 'unparseable_json', raw: { text, logprobs: [], completion_tokens: completionTokens } }
  }
  const catTokens = categoryTokens(text, tokens)
  let note: string | null = null
  let conf_pct = 0
  if (catTokens.length === 0) {
    note = 'no_logprobs_for_category'
  } else {
    conf_pct = confPct(catTokens)
  }
  return {
    ok: true,
    answer: {
      category: obj.category.trim().toUpperCase(),
      intent: obj.intent.trim().toLowerCase(),
      conf_pct,
      reply_len: codepoints(obj.reply.trim()),
    },
    raw: { text, logprobs: catTokens, completion_tokens: completionTokens },
    note,
  }
}

// ---------- ตัวสะสมสตรีม ----------

interface StreamChunk {
  choices?: Array<{
    delta?: { content?: string | null }
    logprobs?: { content?: Array<{ token: string; logprob: number }> | null } | null
    finish_reason?: string | null
  }>
  usage?: { completion_tokens?: number } | null
}

/** สะสม delta.content · logprobs · usage จากแต่ละบรรทัด `data:` ของสตรีม */
export class StreamAccumulator {
  text = ''
  tokens: TokenLogprob[] = []
  completionTokens: number | null = null
  done = false

  /** รับ payload หลัง `data: ` · คืนข้อความ delta ของ chunk นี้ ('' ถ้าไม่มี) */
  push(payload: string): string {
    const p = payload.trim()
    if (p === '[DONE]') {
      this.done = true
      return ''
    }
    if (p === '') return ''
    const chunk = JSON.parse(p) as StreamChunk
    if (chunk.usage && typeof chunk.usage.completion_tokens === 'number') {
      this.completionTokens = chunk.usage.completion_tokens
    }
    const choice = chunk.choices?.[0]
    if (!choice) return ''
    for (const lp of choice.logprobs?.content ?? []) {
      this.tokens.push({ token: lp.token, logprob: lp.logprob })
    }
    const delta = choice.delta?.content ?? ''
    this.text += delta
    return delta
  }

  result(): ParseResult {
    return parseAnswer(this.text, this.tokens, this.completionTokens)
  }
}
