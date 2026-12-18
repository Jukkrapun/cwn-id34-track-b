'use client'

import { useState, type FormEvent } from 'react'

export default function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: form.get('username'), password: form.get('password') }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'เข้าสู่ระบบไม่สำเร็จ')
        setBusy(false)
        return
      }
      // โหลดหน้าใหม่ทั้งหน้าเพื่อให้แถบบนอ่าน session ใหม่
      window.location.assign(next || data.home || '/')
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit} method="post" action="/api/login">
      <label htmlFor="login-username">ชื่อผู้ใช้</label>
      <input id="login-username" name="username" type="text" autoComplete="username" required data-testid="login-username" />
      <label htmlFor="login-password">รหัสผ่าน</label>
      <input
        id="login-password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        data-testid="login-password"
      />
      <div className="actions">
        <button type="submit" disabled={busy} data-testid="login-submit">
          เข้าสู่ระบบ
        </button>
      </div>
      {error && (
        <p className="error" role="alert" data-testid="login-error">
          {error}
        </p>
      )}
    </form>
  )
}
