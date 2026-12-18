// รายงานรายวัน (G9–G11 · DESIGN 10) · วันของรายการ = วันที่ส่งตาม Asia/Bangkok · ใช้สถานะหลังการแก้ผล
// ตัวเลขทุกช่องและ ok_rate มาจาก reportRows() ใน lib/rules.ts ชุดเดียวกับ CSV

import { query } from '@/lib/db'
import { bangkokDate, reportRows, type ReportRow, type StatusCounts } from '@/lib/rules'
import { badRequest } from './http'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** ?date=YYYY-MM-DD · ไม่ระบุ = วันนี้ Asia/Bangkok */
export function reportDate(request: Request): string {
  const raw = new URL(request.url).searchParams.get('date')?.trim()
  if (!raw) return bangkokDate()
  const d = new Date(`${raw}T00:00:00Z`)
  if (!DATE_RE.test(raw) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw) {
    throw badRequest('วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD')
  }
  return raw
}

export async function dailyReport(date: string): Promise<ReportRow[]> {
  const { rows } = await query<StatusCounts & { unit: string }>(
    `SELECT unit,
            count(*) FILTER (WHERE status = 'OK')::int      AS ok,
            count(*) FILTER (WHERE status = 'WARN')::int    AS warn,
            count(*) FILTER (WHERE status = 'ALERT')::int   AS alert,
            count(*) FILTER (WHERE status = 'INVALID')::int AS invalid,
            count(*) FILTER (WHERE status = 'ERROR')::int   AS error
       FROM items
      WHERE (received_at AT TIME ZONE 'Asia/Bangkok')::date = $1::date
      GROUP BY unit`,
    [date],
  )
  return reportRows(date, Object.fromEntries(rows.map((r) => [r.unit, r])))
}
