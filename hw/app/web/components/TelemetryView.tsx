'use client'

// telemetry-pending (P) + upstream-row 1 แถวต่อ 1 upstream · ดึง GET /api/telemetry ทุก 1 วินาที
// telemetry-pending แสดงหลังโหลดครั้งแรกเสร็จเท่านั้น จึงไม่มีค่าว่างหรือค่าเก่าให้ชุดทดสอบอ่านผิด

import { useEffect, useState } from 'react'

interface Upstream {
  upstream: string
  state: 'up' | 'down'
  count: number
  last_ok_at: string | null
  last_fail_at: string | null
  last_result: string | null
}

const POLL_MS = 1000
const fmt = (t: string | null) => (t ? new Date(t).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, 'Z') : '—')

export default function TelemetryView() {
  const [data, setData] = useState<{ pending: number; upstreams: Upstream[] } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const loop = async () => {
      try {
        const res = await fetch('/api/telemetry', { cache: 'no-store' })
        const d = await res.json().catch(() => ({}))
        if (!alive) return
        if (!res.ok) setError(d.error || `โหลดไม่สำเร็จ (HTTP ${res.status})`)
        else {
          setData(d)
          setError('')
        }
      } catch {
        if (alive) setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้')
      }
      if (alive) timer = setTimeout(loop, POLL_MS)
    }
    void loop()
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
    }
  }, [])

  return (
    <div className="card">
      {error && (
        <p className="error" data-testid="telemetry-error">
          {error}
        </p>
      )}
      {data === null ? (
        <p className="muted">กำลังโหลด…</p>
      ) : (
        <>
          <p>
            งานปกติที่ค้าง (P):{' '}
            <strong data-testid="telemetry-pending" data-pending={data.pending}>
              {data.pending}
            </strong>{' '}
            <span className="muted">/ 200</span>
          </p>
          <table data-testid="upstream-table">
            <thead>
              <tr>
                <th>upstream</th>
                <th>สถานะ</th>
                <th className="num">คำตอบตั้งแต่ reset</th>
                <th>ตอบสำเร็จล่าสุด (UTC)</th>
                <th>ล้มเหลวล่าสุด (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {data.upstreams.map((u) => (
                <tr
                  key={u.upstream}
                  data-testid="upstream-row"
                  data-upstream={u.upstream}
                  data-state={u.state}
                  data-count={u.count}
                >
                  <td>{u.upstream}</td>
                  <td>
                    <span className={`badge ${u.state === 'up' ? 'OK' : 'ERROR'}`}>{u.state}</span>
                  </td>
                  <td className="num">{u.count}</td>
                  <td>{fmt(u.last_ok_at)}</td>
                  <td>{fmt(u.last_fail_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.upstreams.length === 0 && <p className="muted">ยังไม่มีคำตอบจาก upstream</p>}
        </>
      )}
    </div>
  )
}
