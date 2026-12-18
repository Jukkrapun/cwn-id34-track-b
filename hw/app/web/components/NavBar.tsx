// แถบบนทุกหน้า: โลโก้ + เมนูตามบทบาท + ผู้ใช้ปัจจุบัน
import type { SessionUser } from '@/app/api/_lib/session'
import LogoutButton from './LogoutButton'

const ROLE_LABEL = { submitter: 'ผู้ส่งงาน', reviewer: 'ผู้ตรวจทาน', admin: 'ผู้ดูแลระบบ' } as const

export default function NavBar({ user }: { user: SessionUser | null }) {
  const links: Array<[string, string]> = []
  if (user?.role === 'submitter') links.push(['/submit', 'ส่งงาน'], ['/results', 'ผล'])
  if (user?.role === 'reviewer') links.push(['/results', 'ผล'], ['/report', 'รายงานรายวัน'])
  if (user?.role === 'admin') links.push(['/telemetry', 'สถานะระบบ'])
  return (
    <header className="topbar">
      <a href="/" className="brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="SupportTriage" width={36} height={36} data-testid="logo" />
        <span>SupportTriage</span>
      </a>
      <nav>
        {links.map(([href, label]) => (
          <a key={href} href={href} data-testid={`nav-${href.slice(1)}`}>
            {label}
          </a>
        ))}
      </nav>
      <div className="who">
        {user ? (
          <>
            <span data-testid="current-user" data-role={user.role} data-unit={user.unit ?? ''}>
              {user.username} · {ROLE_LABEL[user.role]}
              {user.unit ? ` · ${user.unit}` : ''}
            </span>
            <LogoutButton />
          </>
        ) : (
          <a href="/login">เข้าสู่ระบบ</a>
        )}
      </div>
    </header>
  )
}
