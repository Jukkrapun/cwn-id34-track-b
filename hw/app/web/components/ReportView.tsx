'use client'

// report-row 1 แถวต่อ 1 หน่วยงาน (U1 · U2 เสมอ) · ตัวเลขมาจาก GET /api/report ชุดเดียวกับ CSV
// เปลี่ยนวันที่ → ดึงใหม่ · ดึงซ้ำทุก 2 วินาทีให้ตามการแก้ผลทัน

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReportRow } from '@/lib/rules'

const POLL_MS = 2000

export default function ReportView({ initialDate, initialRows }: { initialDate: string; initialRows: ReportRow[] }) {
  const [date, setDate] = useState(initialDate)
  const [rows, setRows] = useState<ReportRow[]>(initialRows)
  const [error, setError] = useState('')
  const dateRef = useRef(date)

  const load = useCallback(async (d: string) => {
    if (!d) return
    try {
      const res = await fetch(`/api/report?date=${encodeURIComponent(d)}`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (d !== dateRef.current) return // ผลของวันที่เก่า
      if (!res.ok) {
        setError(data.error || `โหลดรายงานไม่สำเร็จ (HTTP ${res.status})`)
        return
      }
      setRows(data.rows)
      setError('')
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้')
    }
  }, [])

  useEffect(() => {
    dateRef.current = date
    void load(date)
    const t = setInterval(() => void load(dateRef.current), POLL_MS)
    return () => clearInterval(t)
  }, [date, load])

  const csvHref = `/api/report.csv?date=${encodeURIComponent(date)}`

  return (
    <div className="card">
      <div className="actions" style={{ marginTop: 0 }}>
        <label htmlFor="report-date" style={{ margin: 0 }}>
          วันที่ (Asia/Bangkok)
        </label>
        <input
          id="report-date"
          type="date"
          data-testid="report-date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          style={{ width: 180 }}
        />
        <a className="button" href={csvHref} download={`report-${date}.csv`} data-testid="report-export-csv">
          ส่งออก CSV
        </a>
      </div>
      {error && (
        <p className="error" data-testid="report-error">
          {error}
        </p>
      )}
      <table data-testid="report-table" style={{ marginTop: 16 }}>
        <thead>
          <tr>
            <th>หน่วยงาน</th>
            <th className="num">รวม</th>
            <th className="num">OK</th>
            <th className="num">WARN</th>
            <th className="num">ALERT</th>
            <th className="num">INVALID</th>
            <th className="num">ERROR</th>
            <th className="num">อัตราปกติ (%)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.unit}
              className={r.alert_color === 'red' ? 'red' : ''}
              data-testid="report-row"
              data-date={r.date}
              data-unit={r.unit}
              data-ok-rate={r.ok_rate}
              data-alert={r.alert_color}
              data-total={r.total}
              data-n-ok={r.ok}
              data-n-warn={r.warn}
              data-n-alert={r.alert}
              data-n-invalid={r.invalid}
              data-n-error={r.error}
            >
              <td>{r.unit}</td>
              <td className="num">{r.total}</td>
              <td className="num">{r.ok}</td>
              <td className="num">{r.warn}</td>
              <td className="num">{r.alert}</td>
              <td className="num">{r.invalid}</td>
              <td className="num">{r.error}</td>
              <td className="num" style={r.alert_color === 'red' ? { color: 'var(--alert)', fontWeight: 700 } : undefined}>
                {r.ok_rate}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">อัตราปกติ = OK ÷ (OK + WARN + ALERT) · ไม่นับ INVALID และ ERROR · ต่ำกว่า 60.0 แสดงสีแดง</p>
    </div>
  )
}
