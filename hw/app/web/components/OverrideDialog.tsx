'use client'

// กล่องแก้ผล (G8) ใช้ทั้งบน /results และ /items/<id> · ผู้ตรวจทานเท่านั้น
// เซิร์ฟเวอร์ตรวจเหตุผล ≥ 10 ตัวอักษรและสถานะเอง · ข้อความที่ถูกปฏิเสธแสดงใน override-error

import { useState, type FormEvent } from 'react'

const STATUSES = ['OK', 'WARN', 'ALERT', 'INVALID'] as const

export default function OverrideDialog({
  itemId,
  currentStatus,
  onClose,
  onDone,
}: {
  itemId: string
  currentStatus: string
  onClose: () => void
  onDone: () => void
}) {
  const initial = (STATUSES as readonly string[]).includes(currentStatus) ? currentStatus : 'OK'
  const [status, setStatus] = useState(initial)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`/api/items/${itemId}/override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reason }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setError(data.error || `แก้ผลไม่สำเร็จ (HTTP ${res.status})`)
        return
      }
      onDone()
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog" role="dialog" aria-modal="true" aria-label="แก้ผล" data-testid="override-dialog" onSubmit={onSubmit}>
        <h2>แก้ผล</h2>
        <p className="muted">สถานะปัจจุบัน {currentStatus}</p>
        <label htmlFor={`override-status-${itemId}`}>สถานะใหม่</label>
        <select
          id={`override-status-${itemId}`}
          data-testid="override-status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <label htmlFor={`override-reason-${itemId}`}>เหตุผล (อย่างน้อย 10 ตัวอักษร)</label>
        <input
          id={`override-reason-${itemId}`}
          type="text"
          data-testid="override-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          autoFocus
        />
        {error && (
          <p className="error" role="alert" data-testid="override-error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" disabled={busy} data-testid="override-submit">
            บันทึก
          </button>
          <button type="button" className="secondary" onClick={onClose} data-testid="override-cancel">
            ยกเลิก
          </button>
        </div>
      </form>
    </div>
  )
}
