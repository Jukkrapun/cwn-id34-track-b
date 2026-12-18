// POST /api/test/reset · ต้องมี X-Test-Key (FR-18 · DESIGN 9.3)
// ลบ items · batches · attempts · overrides · upstream_stats คงบัญชีผู้ใช้ · paused = false · consecutive_urgent = 0
// item_seq เริ่มที่ 1 ใหม่ (data-seq ถัดไป = 1) · ปิด stream ที่เปิดค้างในหน่วยความจำ

import { tx } from '@/lib/db'
import { bus } from '../../_lib/bus'
import { handle, json } from '../../_lib/http'
import { SUBMIT_LOCK } from '../../_lib/submit'
import { requireTestKey } from '../../_lib/testapi'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = handle(async (request: Request) => {
  requireTestKey(request)
  await tx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [SUBMIT_LOCK])
    await client.query('TRUNCATE overrides, attempts, items, batches, upstream_stats RESTART IDENTITY')
    await client.query('ALTER SEQUENCE item_seq RESTART WITH 1')
    await client.query('UPDATE dispatcher_state SET paused = false, consecutive_urgent = 0 WHERE id = 1')
  })
  bus.emit('reset')
  bus.emit('dispatcher', { paused: false })
  return json({ ok: true, paused: false, next_seq: 1 })
})
