// GET /api/report/csv?date=YYYY-MM-DD · ผู้ตรวจทานเท่านั้น (G11 · G12)
// date,unit,total,ok,warn,alert,invalid,error,ok_rate · UTF-8 · 1 แถวต่อหน่วยงาน · ตัวเลขชุดเดียวกับ /api/report

import { reportCsv } from '@/lib/rules'
import { requireUser } from '../../_lib/auth'
import { handle } from '../../_lib/http'
import { dailyReport, reportDate } from '../../_lib/report'
import { CAN } from '../../_lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = handle(async (request: Request) => {
  await requireUser(request, CAN.report)
  const date = reportDate(request)
  return new Response(reportCsv(await dailyReport(date)), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="report-${date}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
})
