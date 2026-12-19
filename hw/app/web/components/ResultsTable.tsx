'use client'

// ตารางผล (DESIGN 9.4): ทุกรายการที่มีสิทธิ์เห็นในหน้าเดียว ไม่แบ่งหน้า · ใหม่อยู่บน
// ดึง GET /api/items ซ้ำทุก 1 วินาที (รอบถัดไปเริ่มหลังรอบก่อนจบ จึงไม่ซ้อนกัน)

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ItemRow } from '@/app/api/_lib/items'
import OverrideDialog from './OverrideDialog'

export const RESULTS_POLL_MS = 1000

const FINAL = new Set(['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'])

// FR-24: ตัวกรองสถานะฝั่งเบราว์เซอร์ · ค่าเริ่มต้นแสดงทั้งหมด
const STATUS_FILTERS = ['ALL', 'ALERT', 'WARN'] as const
type StatusFilter = (typeof STATUS_FILTERS)[number]

export default function ResultsTable({ initial, canOverride }: { initial: ItemRow[]; canOverride: boolean }) {
  const [items, setItems] = useState<ItemRow[]>(initial)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<ItemRow | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL')
  const shown = statusFilter === 'ALL' ? items : items.filter((r) => r.status === statusFilter)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = useRef(true)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/items', { cache: 'no-store' })
      if (res.status === 401) {
        window.location.assign('/login?next=/results')
        return
      }
      if (!res.ok) throw new Error(String(res.status))
      const data = (await res.json()) as { items: ItemRow[] }
      if (alive.current) {
        setItems(data.items)
        setError('')
      }
    } catch {
      if (alive.current) setError('อัปเดตผลไม่สำเร็จ กำลังลองใหม่')
    }
  }, [])

  useEffect(() => {
    alive.current = true
    const loop = async () => {
      await refresh()
      if (alive.current) timer.current = setTimeout(loop, RESULTS_POLL_MS)
    }
    timer.current = setTimeout(loop, RESULTS_POLL_MS)
    return () => {
      alive.current = false
      if (timer.current) clearTimeout(timer.current)
    }
  }, [refresh])

  return (
    <>
      <p className="muted" data-testid="results-count" data-count={items.length}>
        ทั้งหมด {items.length} รายการ · อัปเดตอัตโนมัติทุก {RESULTS_POLL_MS / 1000} วินาที
        {error && <span className="error-inline"> · {error}</span>}
      </p>
      <label className="muted">
        กรองสถานะ{' '}
        <select
          data-testid="results-filter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
        >
          {STATUS_FILTERS.map((f) => (
            <option key={f} value={f}>
              {f === 'ALL' ? 'ทั้งหมด' : f}
            </option>
          ))}
        </select>
      </label>
      <table data-testid="results-table">
        <thead>
          <tr>
            <th>ชุด</th>
            <th className="num">บรรทัด</th>
            <th>หน่วยงาน</th>
            <th>ด่วน</th>
            <th>ข้อความ</th>
            <th>สถานะ</th>
            <th>ป้ายระบบ</th>
            <th className="num">seq</th>
            <th className="num">ส่ง</th>
            <th>upstream</th>
            <th>request id</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr
              key={r.id}
              data-testid="result-row"
              data-id={r.id}
              data-batch={r.batch_id}
              data-item={r.item}
              data-unit={r.unit}
              data-urgent={r.urgent ? 'true' : 'false'}
              data-status={r.status}
              data-original-status={r.original_status ?? ''}
              data-seq={r.seq ?? ''}
              data-attempts={r.attempts}
              data-upstream={r.upstream ?? ''}
              data-request-id={r.request_id ?? ''}
            >
              <td>{r.batch_id}</td>
              <td className="num">{r.item}</td>
              <td>{r.unit}</td>
              <td>{r.urgent ? <span className="urgent">ด่วน</span> : ''}</td>
              <td className="text">{r.text}</td>
              <td>
                <span className={`badge ${r.status}`}>{r.status}</span>
                {r.overridden && <span className="muted"> (แก้แล้ว)</span>}
              </td>
              <td>{r.original_status ?? ''}</td>
              <td className="num">{r.seq ?? ''}</td>
              <td className="num">{r.attempts}</td>
              <td>{r.upstream ?? ''}</td>
              <td className="muted">{r.request_id ?? ''}</td>
              <td>
                <a href={`/items/${r.id}`} data-testid="result-link">
                  รายละเอียด
                </a>
                {canOverride && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="small"
                      data-testid="override-open"
                      title={FINAL.has(r.status) && r.status !== 'ERROR' ? 'แก้ผล' : 'ยังแก้ไม่ได้'}
                      onClick={() => setEditing(r)}
                    >
                      แก้ผล
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {items.length === 0 && <p className="muted" data-testid="results-empty">ยังไม่มีรายการ</p>}
      {editing && (
        <OverrideDialog
          itemId={editing.id}
          currentStatus={editing.status}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null)
            void refresh()
          }}
        />
      )}
    </>
  )
}
