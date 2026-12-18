// /report · ผู้ตรวจทานเท่านั้น · เปิดมาเป็นวันนี้ตาม Asia/Bangkok (G9–G11 · DESIGN 10)

import { dailyReport } from '@/app/api/_lib/report'
import { CAN } from '@/app/api/_lib/session'
import Forbidden from '@/components/Forbidden'
import ReportView from '@/components/ReportView'
import { requirePageUser } from '@/components/page-session'
import { bangkokDate } from '@/lib/rules'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'รายงานรายวัน · SupportTriage' }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const user = await requirePageUser(CAN.report, '/report')
  if (!user) return <Forbidden />
  const { date: asked } = await searchParams
  const date = typeof asked === 'string' && DATE_RE.test(asked) ? asked : bangkokDate()
  const rows = await dailyReport(date)
  return (
    <section>
      <h1>รายงานรายวัน</h1>
      <ReportView initialDate={date} initialRows={rows} />
    </section>
  )
}
