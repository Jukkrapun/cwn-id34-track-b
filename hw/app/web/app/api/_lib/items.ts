// อ่านรายการตามสิทธิ์ (G12): ผู้ส่งงานเห็นเฉพาะหน่วยงานตัวเอง · ผู้ตรวจทานเห็นทุกหน่วยงาน · ผู้ดูแลระบบไม่เห็น
// ชื่อช่องของแถวตรงกับ data-* ของ result-row (DESIGN 9.4) เพื่อให้หน้าเว็บใส่ค่าได้ตรง ๆ

import { query } from '@/lib/db'
import { forbidden, notFound } from './http'
import type { SessionUser } from './session'

export const ROW_COLUMNS = `
  i.id, i.batch_id::int AS batch_id, i.idx AS item, i.unit, i.urgent, i.line AS text, i.status,
  i.system_status AS original_status, i.seq::int AS seq, i.attempts,
  i.last_upstream AS upstream, i.last_request_id AS request_id,
  i.answer->>'category' AS category, i.answer->>'intent' AS intent,
  (i.answer->>'conf_pct')::int AS conf_pct, (i.answer->>'reply_len')::int AS reply_len,
  i.ttft_ms, i.error, i.received_at, i.finished_at,
  EXISTS (SELECT 1 FROM overrides o WHERE o.item_id = i.id) AS overridden`

export interface ItemRow {
  id: string
  batch_id: number
  item: number
  unit: string
  urgent: boolean
  text: string
  status: string
  original_status: string | null
  seq: number | null
  attempts: number
  upstream: string | null
  request_id: string | null
  category: string | null
  intent: string | null
  conf_pct: number | null
  reply_len: number | null
  ttft_ms: number | null
  error: string | null
  received_at: string
  finished_at: string | null
  overridden: boolean
}

/** ทุกรายการที่ผู้ใช้มีสิทธิ์เห็น ใหม่อยู่บน (ชุดล่าสุดก่อน · ในชุดเรียงตามบรรทัด) ไม่แบ่งหน้า */
export async function listItems(user: SessionUser): Promise<ItemRow[]> {
  const unit = user.role === 'submitter' ? user.unit : null
  const { rows } = await query<ItemRow>(
    `SELECT ${ROW_COLUMNS} FROM items i
      WHERE ($1::text IS NULL OR i.unit = $1)
      ORDER BY i.batch_id DESC, i.idx ASC
      LIMIT 5000`,
    [unit],
  )
  return rows
}

/** รายการเดียว · ไม่มี → 404 · คนละหน่วยงาน → 403 */
export async function loadVisibleItem<T extends { unit: string }>(
  user: SessionUser,
  id: string,
  columns: string = ROW_COLUMNS,
): Promise<T> {
  const { rows } = await query<T>(`SELECT ${columns} FROM items i WHERE i.id = $1`, [id])
  const row = rows[0]
  if (!row) throw notFound()
  if (user.role === 'submitter' && row.unit !== user.unit) throw forbidden()
  return row
}

export const DETAIL_COLUMNS = `${ROW_COLUMNS},
  i.customer_text, i.text_len, i.reply_draft, i.reply_text, i.answer, i.raw, i.picked_at`

export async function itemDetail(user: SessionUser, id: string) {
  const item = await loadVisibleItem<ItemRow & Record<string, unknown>>(user, id, DETAIL_COLUMNS)
  const [overrides, attempts] = await Promise.all([
    query(
      `SELECT o.id::int AS id, o.from_status, o.to_status, o.reason, u.username AS reviewer, o.created_at
         FROM overrides o JOIN users u ON u.id = o.reviewer_id
        WHERE o.item_id = $1 ORDER BY o.id`,
      [id],
    ),
    query(
      `SELECT n, t_send, t_first, t_end, http_status, x_upstream, request_id, error
         FROM attempts WHERE item_id = $1 ORDER BY n`,
      [id],
    ),
  ])
  return { ...item, overrides: overrides.rows, attempt_log: attempts.rows }
}
