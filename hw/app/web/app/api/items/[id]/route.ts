// GET /api/items/<id> · สิทธิ์เหมือนหน้าผล · รายละเอียด + ประวัติการแก้ผล + ความพยายามที่ส่ง

import { requireUser } from '../../_lib/auth'
import { handle, itemId, json, type IdContext } from '../../_lib/http'
import { itemDetail } from '../../_lib/items'
import { CAN } from '../../_lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = handle(async (request: Request, ctx: IdContext) => {
  const user = await requireUser(request, CAN.view)
  return json({ item: await itemDetail(user, await itemId(ctx)) })
})
