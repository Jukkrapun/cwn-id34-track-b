// ผู้ใช้ของหน้าเว็บฝั่งเซิร์ฟเวอร์ (server component) · middleware.ts ตรวจสิทธิ์ก่อนแล้ว ที่นี่ตรวจซ้ำเป็นชั้นที่สอง
// ยังไม่ล็อกอิน → /login?next=… · ล็อกอินแล้วแต่บทบาทไม่ตรง → หน้า 403 (forbidden.tsx ใน components)

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { SESSION_COOKIE, verifySession, type Role, type SessionUser } from '@/app/api/_lib/session'

export async function pageUser(): Promise<SessionUser | null> {
  const jar = await cookies()
  return verifySession(jar.get(SESSION_COOKIE)?.value)
}

/** ผู้ใช้ที่มีบทบาทตรง · ไม่มี session → redirect · บทบาทไม่ตรง → null (หน้าแสดง <Forbidden />) */
export async function requirePageUser(roles: readonly Role[], next: string): Promise<SessionUser | null> {
  const user = await pageUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`)
  return roles.includes(user.role) ? user : null
}
