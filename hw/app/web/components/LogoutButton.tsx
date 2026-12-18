'use client'

export default function LogoutButton() {
  async function logout() {
    try {
      await fetch('/api/logout', { method: 'POST' })
    } finally {
      window.location.assign('/login')
    }
  }
  return (
    <button type="button" data-testid="logout" className="link-button" onClick={logout}>
      ออกจากระบบ
    </button>
  )
}
