'use client'

import { useState, type FormEvent } from 'react'

export default function SubmitForm() {
  const [text, setText] = useState('')
  const [urgent, setUrgent] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await fetch('/api/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, urgent }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const retry = res.headers.get('Retry-After')
        setError((data.error || `ส่งไม่สำเร็จ (HTTP ${res.status})`) + (res.status === 429 && retry ? ` · ลองใหม่ใน ${retry} วินาที` : ''))
        return
      }
      setNotice(`รับชุดที่ ${data.batch_id} แล้ว ${data.items} รายการ${data.urgent ? ' (ด่วน)' : ''}`)
      setText('')
      setUrgent(false)
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <label htmlFor="submit-text">ข้อความลูกค้า</label>
      <textarea
        id="submit-text"
        name="text"
        data-testid="submit-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'[[ORDER:90:120]] where is my order\nrefund please'}
      />
      <label className="check">
        <input
          type="checkbox"
          name="urgent"
          data-testid="submit-urgent"
          checked={urgent}
          onChange={(e) => setUrgent(e.target.checked)}
        />
        ชุดด่วน
      </label>
      <div className="actions">
        <button type="submit" disabled={busy} data-testid="submit-send">
          ส่งงาน
        </button>
        <a href="/results">ดูผล</a>
      </div>
      {error && (
        <p className="error" role="alert" data-testid="submit-error">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice" role="status" data-testid="submit-ok">
          {notice} · <a href="/results">ไปหน้าผล</a>
        </p>
      )}
    </form>
  )
}
