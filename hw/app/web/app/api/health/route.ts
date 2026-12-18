// GET /api/health · 200 {"status":"ok"} เมื่อต่อฐานข้อมูลได้และ migration เสร็จ (FR-17) · ไม่ต้องล็อกอิน

import { query } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  try {
    await query('SELECT 1 FROM dispatcher_state WHERE id = 1')
    await query('SELECT 1 FROM users LIMIT 1')
    return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ status: 'error' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
