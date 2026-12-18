// /results · ผู้ส่งงาน (หน่วยงานตัวเอง) · ผู้ตรวจทาน (ทุกหน่วยงาน) · DESIGN 9.4
// แถวแรกเรนเดอร์จากเซิร์ฟเวอร์ (listItems เดียวกับ GET /api/items) แล้ว ResultsTable ดึงซ้ำเองทุก 1 วินาที

import { listItems } from '@/app/api/_lib/items'
import { CAN } from '@/app/api/_lib/session'
import Forbidden from '@/components/Forbidden'
import ResultsTable from '@/components/ResultsTable'
import { requirePageUser } from '@/components/page-session'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'ผล · SupportTriage' }

export default async function ResultsPage() {
  const user = await requirePageUser(CAN.view, '/results')
  if (!user) return <Forbidden />
  // Date → string ให้ส่งเข้า client component ได้ตรงกับรูปแบบของ JSON จาก API
  const items = JSON.parse(JSON.stringify(await listItems(user)))
  return (
    <section>
      <h1>ผล{user.role === 'submitter' ? ` · หน่วยงาน ${user.unit}` : ' · ทุกหน่วยงาน'}</h1>
      <ResultsTable initial={items} canOverride={user.role === 'reviewer'} />
    </section>
  )
}
