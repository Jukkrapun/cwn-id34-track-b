// POST /api/test/dispatcher · body {"paused": true|false} · ต้องมี X-Test-Key (FR-18 · DESIGN 9.3)
// หยุดหรือเปิดการหยิบของ Dispatcher (รายการที่กำลังส่งอยู่ทำต่อจนจบ) · สถานะเก็บใน dispatcher_state

import { query } from '@/lib/db'
import { bus } from '../../_lib/bus'
import { badRequest, handle, json, readBody } from '../../_lib/http'
import { requireTestKey } from '../../_lib/testapi'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = handle(async (request: Request) => {
  requireTestKey(request)
  const body = await readBody(request)
  if (typeof body.paused !== 'boolean') throw badRequest('body ต้องเป็น {"paused": true} หรือ {"paused": false}')
  const { rows } = await query<{ paused: boolean; consecutive_urgent: number }>(
    'UPDATE dispatcher_state SET paused = $1 WHERE id = 1 RETURNING paused, consecutive_urgent',
    [body.paused],
  )
  bus.emit('dispatcher', { paused: rows[0].paused })
  if (!rows[0].paused) bus.emit('outbox', null)
  return json(rows[0])
})

export const GET = handle(async (request: Request) => {
  requireTestKey(request)
  const { rows } = await query('SELECT paused, consecutive_urgent FROM dispatcher_state WHERE id = 1')
  return json(rows[0])
})
