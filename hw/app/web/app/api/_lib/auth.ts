// ตรวจสิทธิ์ใน API ทุกตัว (G12 · DESIGN 11) · ไม่ล็อกอิน → 401 · ล็อกอินแล้วแต่บทบาทไม่ตรง → 403

import bcrypt from 'bcryptjs'
import { query } from '@/lib/db'
import { forbidden, unauthenticated } from './http'
import { readCookie, verifySession, type Role, type SessionUser } from './session'

export async function currentUser(request: Request): Promise<SessionUser | null> {
  return verifySession(readCookie(request.headers.get('cookie')))
}

export async function requireUser(request: Request, roles?: readonly Role[]): Promise<SessionUser> {
  const user = await currentUser(request)
  if (!user) throw unauthenticated()
  if (roles && !roles.includes(user.role)) throw forbidden()
  return user
}

/** ตรวจชื่อผู้ใช้ + รหัสผ่าน (bcrypt) · ผิด → null */
export async function checkLogin(username: string, password: string): Promise<SessionUser | null> {
  if (!username || !password) return null
  const { rows } = await query<{ id: number; username: string; password_hash: string; role: Role; unit: 'U1' | 'U2' | null }>(
    'SELECT id, username, password_hash, role, unit FROM users WHERE username = $1',
    [username],
  )
  const row = rows[0]
  if (!row || !(await bcrypt.compare(password, row.password_hash))) return null
  return { id: row.id, username: row.username, role: row.role, unit: row.unit }
}
