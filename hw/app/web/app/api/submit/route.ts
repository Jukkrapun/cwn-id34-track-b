// POST /api/submit (ชื่อเดิมใน DESIGN: POST /api/batches) · ผู้ส่งงานเท่านั้น (G12)
// body: {"text": "บรรทัดละ 1 รายการ", "urgent": bool} หรือ {"lines": [...], "urgent": bool} (JSON หรือฟอร์ม)
// 201 {"batch_id", "items", "ids", "urgent"} · 400 G1–G3 · 429 G6 + Retry-After · 401 · 403

import { requireUser } from '../_lib/auth'
import { handle, readBody, truthy } from '../_lib/http'
import { CAN } from '../_lib/session'
import { acceptBatch, acceptedResponse, batchText } from '../_lib/submit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = handle(async (request: Request) => {
  const user = await requireUser(request, CAN.submit)
  const body = await readBody(request)
  return acceptedResponse(await acceptBatch(user, batchText(body), truthy(body.urgent)))
})
