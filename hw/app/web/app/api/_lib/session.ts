// Session cookie (DESIGN 1 · 11): JWT HS256 เซ็นด้วย SESSION_SECRET ผ่าน jose · cookie HttpOnly · SameSite=Lax
// ใช้ jose อย่างเดียว (ไม่แตะ pg) จึง import ได้ทั้งจาก middleware.ts · route handler · server component ของหน้าเว็บ

import { SignJWT } from 'jose/jwt/sign'
import { jwtVerify } from 'jose/jwt/verify'

export type Role = 'submitter' | 'reviewer' | 'admin'

export interface SessionUser {
  id: number
  username: string
  role: Role
  unit: 'U1' | 'U2' | null
}

export const SESSION_COOKIE = 'st_session'
export const SESSION_TTL_SECONDS = 12 * 60 * 60

const ROLES: readonly Role[] = ['submitter', 'reviewer', 'admin']

function secret(): Uint8Array {
  return new TextEncoder().encode(process.env.SESSION_SECRET || 'dev-only-session-secret-change-in-gpu-mode')
}

export async function signSession(user: SessionUser): Promise<string> {
  return new SignJWT({ uid: user.id, username: user.username, role: user.role, unit: user.unit })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secret())
}

/** ค่า cookie → ผู้ใช้ หรือ null (ไม่มี · ลายเซ็นผิด · หมดอายุ) */
export async function verifySession(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] })
    const role = payload.role as Role
    if (typeof payload.uid !== 'number' || typeof payload.username !== 'string' || !ROLES.includes(role)) return null
    const unit = payload.unit === 'U1' || payload.unit === 'U2' ? payload.unit : null
    return { id: payload.uid, username: payload.username, role, unit }
  } catch {
    return null
  }
}

export function sessionCookie(value: string, maxAge = SESSION_TTL_SECONDS): string {
  const parts = [`${SESSION_COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`]
  if (process.env.COOKIE_SECURE === '1') parts.push('Secure')
  return parts.join('; ')
}

export function readCookie(header: string | null, name: string = SESSION_COOKIE): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return null
}

// ---------- G12 ----------

/** สิทธิ์ของหน้าเว็บ (ใช้ใน middleware) · เส้นทางที่ไม่อยู่ในตารางนี้ไม่บังคับบทบาท */
export const PAGE_ROLES: ReadonlyArray<readonly [prefix: string, roles: readonly Role[]]> = [
  ['/submit', ['submitter']],
  ['/results', ['submitter', 'reviewer']],
  ['/items', ['submitter', 'reviewer']],
  ['/report', ['reviewer']],
  ['/telemetry', ['admin']],
]

export const CAN = {
  submit: ['submitter'],
  view: ['submitter', 'reviewer'],
  override: ['reviewer'],
  report: ['reviewer'],
  telemetry: ['admin'],
} as const satisfies Record<string, readonly Role[]>

/** หน้าแรกของแต่ละบทบาท */
export function homeFor(role: Role): string {
  return role === 'submitter' ? '/submit' : role === 'reviewer' ? '/results' : '/telemetry'
}
