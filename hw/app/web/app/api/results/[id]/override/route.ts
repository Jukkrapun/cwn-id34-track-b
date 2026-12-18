// POST /api/results/<id>/override (ชื่อเดิมใน DESIGN: POST /api/items/<id>/override) · ผู้ตรวจทานเท่านั้น (G8 · G12)
// body {"status": "OK|WARN|ALERT|INVALID", "reason": "≥ 10 ตัวอักษรหลังตัดช่องว่าง"}
// 200 {"item", "override"} · 400 เหตุผลสั้น/สถานะใหม่ผิด · 401 · 403 · 404 · 409 ยังไม่มีสถานะสุดท้ายหรือเป็น ERROR
// system_status (data-original-status) ไม่เปลี่ยน · บันทึกป้ายก่อนแก้ ผู้แก้ เวลา เหตุผลใน overrides ทุกครั้ง

import { tx } from '@/lib/db'
import { OVERRIDE_STATUSES, validateOverride } from '@/lib/rules'
import { requireUser } from '../../../_lib/auth'
import { ApiError, badRequest, handle, itemId, json, notFound, readBody, type IdContext } from '../../../_lib/http'
import { ROW_COLUMNS } from '../../../_lib/items'
import { CAN } from '../../../_lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = handle(async (request: Request, ctx: IdContext) => {
  const user = await requireUser(request, CAN.override)
  const id = await itemId(ctx)
  const body = await readBody(request)
  const next = typeof body.status === 'string' ? body.status.trim().toUpperCase() : ''
  const reason = typeof body.reason === 'string' ? body.reason : ''

  const result = await tx(async (client) => {
    const cur = await client.query<{ status: string }>('SELECT status FROM items WHERE id = $1 FOR UPDATE', [id])
    if (!cur.rows[0]) throw notFound()
    const from = cur.rows[0].status
    if (!(OVERRIDE_STATUSES as readonly string[]).includes(from)) {
      throw new ApiError(409, `แก้ได้เฉพาะรายการที่มีสถานะ ${OVERRIDE_STATUSES.join(' · ')} (สถานะปัจจุบัน ${from})`, {
        code: 'not_overridable',
        rule: 'G8',
      })
    }
    const check = validateOverride(from, next, reason)
    if (!check.ok) throw badRequest(check.error, { rule: 'G8' })
    const ov = await client.query(
      `INSERT INTO overrides (item_id, from_status, to_status, reason, reviewer_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id::int AS id, from_status, to_status, reason, created_at`,
      [id, from, next, check.reason, user.id],
    )
    await client.query('UPDATE items SET status = $2 WHERE id = $1', [id, next])
    const item = await client.query(`SELECT ${ROW_COLUMNS} FROM items i WHERE i.id = $1`, [id])
    return { item: item.rows[0], override: { ...ov.rows[0], reviewer: user.username } }
  })
  return json(result)
})
