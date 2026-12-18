// GET /api/results (ชื่อเดิมใน DESIGN: GET /api/items) · ผู้ส่งงาน (หน่วยงานตัวเอง) · ผู้ตรวจทาน (ทุกหน่วยงาน)
// {"items": [...]} ใหม่อยู่บน ไม่แบ่งหน้า · ผู้ดูแลระบบ 403 (ไม่เห็นข้อความลูกค้า)

import { requireUser } from '../_lib/auth'
import { handle, json } from '../_lib/http'
import { listItems } from '../_lib/items'
import { CAN } from '../_lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = handle(async (request: Request) => {
  const user = await requireUser(request, CAN.view)
  return json({ items: await listItems(user) })
})
