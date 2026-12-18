// POST /api/items/<id>/resubmit (FR-16) · ผู้ส่งงานของหน่วยงานนั้น · รายการต้องเป็น ERROR
// สร้างชุดใหม่ 1 รายการด้วยข้อความเดิมและธงด่วนเดิม ผ่าน G1–G3 · G6 ตามปกติ → 201 เหมือน /api/submit

import { requireUser } from '../../../_lib/auth'
import { ApiError, handle, itemId, type IdContext } from '../../../_lib/http'
import { loadVisibleItem } from '../../../_lib/items'
import { CAN } from '../../../_lib/session'
import { acceptBatch, acceptedResponse } from '../../../_lib/submit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = handle(async (request: Request, ctx: IdContext) => {
  const user = await requireUser(request, CAN.submit)
  const item = await loadVisibleItem<{ unit: string; status: string; line: string; urgent: boolean }>(
    user,
    await itemId(ctx),
    'i.unit, i.status, i.line, i.urgent',
  )
  if (item.status !== 'ERROR') {
    throw new ApiError(409, 'ส่งใหม่ได้เฉพาะรายการที่มีสถานะ ERROR', { code: 'not_error' })
  }
  return acceptedResponse(await acceptBatch(user, item.line, item.urgent))
})
