// API ทดสอบ (FR-18 · DESIGN 9.3) · ENABLE_TEST_API ไม่ใช่ "1" → 404 · X-Test-Key ไม่ตรง TEST_KEY → 403

import { timingSafeEqual } from 'node:crypto'
import { ApiError, forbidden } from './http'

export function requireTestKey(request: Request): void {
  if (process.env.ENABLE_TEST_API !== '1') throw new ApiError(404, 'ไม่พบข้อมูล', { code: 'not_found' })
  const given = Buffer.from(request.headers.get('x-test-key') ?? '')
  const expected = Buffer.from(process.env.TEST_KEY ?? '')
  if (!expected.length || given.length !== expected.length || !timingSafeEqual(given, expected)) throw forbidden()
}
