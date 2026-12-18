// GET /api/telemetry · ผู้ดูแลระบบเท่านั้น (G12 · FR-14) · ไม่มีข้อความลูกค้า
// {"pending": P, "upstreams": [{upstream, state, count, last_ok_at, last_fail_at, last_result}]}
// state (DESIGN 7.5): down เมื่อ last_result = fail หรือ (last_ok_at เก่ากว่า 30 วินาที และมี upstream อื่นที่ ok ภายใน 30 วินาที)

import { query } from '@/lib/db'
import { requireUser } from '../_lib/auth'
import { handle, json } from '../_lib/http'
import { CAN } from '../_lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = handle(async (request: Request) => {
  await requireUser(request, CAN.telemetry)
  const [pending, upstreams] = await Promise.all([
    query<{ p: number }>(
      `SELECT count(*)::int AS p FROM items WHERE urgent = false AND status IN ('QUEUED','PROCESSING')`,
    ),
    query(
      `WITH s AS (
         SELECT *, last_ok_at IS NOT NULL AND last_ok_at >= now() - interval '30 seconds' AS fresh
           FROM upstream_stats)
       SELECT s.upstream, s.count, s.last_ok_at, s.last_fail_at, s.last_result,
              CASE WHEN s.last_result = 'fail'
                     OR (NOT s.fresh AND EXISTS (SELECT 1 FROM s o WHERE o.upstream <> s.upstream AND o.fresh))
                   THEN 'down' ELSE 'up' END AS state
         FROM s
        ORDER BY s.upstream`,
    ),
  ])
  return json({ pending: pending.rows[0].p, upstreams: upstreams.rows })
})
