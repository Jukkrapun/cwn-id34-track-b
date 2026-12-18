// การรับชุด (DESIGN 7.1) ใช้ร่วมกันโดย POST /api/submit · /api/batches · /api/items/<id>/resubmit
// G1–G3 ตรวจก่อนเปิด transaction · G6 นับ P และ INSERT ใต้ pg_advisory_xact_lock(4206) เดียวกัน
// ถูกปฏิเสธข้อใด → ไม่บันทึกรายการใดของชุดนั้น

import { tx } from '@/lib/db'
import { aiMode, checkCapacity, customerText, validateBatch } from '@/lib/rules'
import { ApiError, badRequest, json } from './http'
import { bus } from './bus'
import type { SessionUser } from './session'

export const SUBMIT_LOCK = 4206

export interface Accepted {
  batch_id: number
  items: number
  ids: string[]
  urgent: boolean
}

export async function acceptBatch(user: SessionUser, text: string, urgent: boolean): Promise<Accepted> {
  if (!user.unit) throw new ApiError(403, 'บัญชีนี้ไม่มีหน่วยงาน ส่งงานไม่ได้', { code: 'forbidden' })
  const mode = aiMode()
  const check = validateBatch(text, urgent, mode)
  if (!check.ok) throw badRequest(check.error, { rule: check.rule })
  const lines = check.lines
  const n = lines.length

  const accepted = await tx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [SUBMIT_LOCK])
    if (!urgent) {
      const { rows } = await client.query<{ p: number }>(
        `SELECT count(*)::int AS p FROM items WHERE urgent = false AND status IN ('QUEUED','PROCESSING')`,
      )
      const cap = checkCapacity(rows[0].p, n, urgent)
      if (!cap.ok) {
        throw new ApiError(429, cap.error, { code: 'queue_full', rule: 'G6', retry_after: cap.retryAfter }, {
          'Retry-After': String(cap.retryAfter),
        })
      }
    }
    const batch = await client.query<{ id: string }>(
      'INSERT INTO batches (user_id, unit, urgent, item_count) VALUES ($1, $2, $3, $4) RETURNING id',
      [user.id, user.unit, urgent, n],
    )
    const batchId = Number(batch.rows[0].id)
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO items (batch_id, idx, unit, urgent, line, customer_text, text_len, status)
       SELECT $1, t.idx, $2, $3, t.line, t.customer_text, t.text_len, 'QUEUED'
         FROM unnest($4::int[], $5::text[], $6::text[], $7::int[]) AS t(idx, line, customer_text, text_len)
        ORDER BY t.idx
       RETURNING id`,
      [
        batchId,
        user.unit,
        urgent,
        lines.map((l) => l.idx),
        lines.map((l) => l.text),
        lines.map((l) => customerText(l.text, mode)),
        lines.map((l) => l.L),
      ],
    )
    await client.query(`SELECT pg_notify('outbox', $1)`, [String(batchId)])
    return { batch_id: batchId, items: n, ids: inserted.rows.map((r) => r.id), urgent }
  })
  bus.emit('outbox', accepted)
  return accepted
}

/** body → ข้อความทั้งชุด: {"text": "..."} หรือ {"lines": [...]} */
export function batchText(body: Record<string, unknown>): string {
  if (Array.isArray(body.lines)) {
    if (!body.lines.every((l) => typeof l === 'string')) throw badRequest('lines ต้องเป็นรายการข้อความ')
    return (body.lines as string[]).join('\n')
  }
  if (typeof body.text === 'string') return body.text
  return ''
}

export function acceptedResponse(a: Accepted): Response {
  return json(a, 201)
}
