// GET /api/report?date=YYYY-MM-DD · ผู้ตรวจทานเท่านั้น (G12)
// {"date", "rows": [{date, unit, total, ok, warn, alert, invalid, error, ok_rate, ok_rate_tenths, alert_color}]}
// แถว U1 · U2 เสมอ · ok_rate = data-ok-rate (G9) · alert_color = data-alert (G10)

import { requireUser } from '../_lib/auth'
import { handle, json } from '../_lib/http'
import { dailyReport, reportDate } from '../_lib/report'
import { CAN } from '../_lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = handle(async (request: Request) => {
  await requireUser(request, CAN.report)
  const date = reportDate(request)
  return json({ date, rows: await dailyReport(date) })
})
