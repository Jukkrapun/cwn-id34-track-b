// รูปแบบคำตอบของ API เว็บ · ผิดกติกา/สิทธิ์: {"error": "<ข้อความภาษาไทย>", ...}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra: Record<string, unknown> = {},
    public headers: Record<string, string> = {},
  ) {
    super(message)
  }
}

export const unauthenticated = () => new ApiError(401, 'กรุณาเข้าสู่ระบบก่อน', { code: 'unauthenticated' })
export const forbidden = () => new ApiError(403, 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้', { code: 'forbidden' })
export const notFound = () => new ApiError(404, 'ไม่พบข้อมูล', { code: 'not_found' })
export const badRequest = (message: string, extra: Record<string, unknown> = {}) =>
  new ApiError(400, message, { code: 'bad_request', ...extra })

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
}

/** ครอบ handler: ApiError → คำตอบตามรหัส · อย่างอื่น → 500 (ไม่พิมพ์ข้อความลูกค้าลง log) */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args)
    } catch (error) {
      if (error instanceof ApiError) {
        return json({ error: error.message, ...error.extra }, error.status, error.headers)
      }
      console.error('[api] unexpected error:', error instanceof Error ? error.message : String(error))
      return json({ error: 'ระบบขัดข้อง กรุณาลองใหม่', code: 'internal_error' }, 500)
    }
  }
}

/** อ่าน body เป็น object: JSON หรือฟอร์ม (urlencoded / multipart) */
export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get('content-type') ?? ''
  if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
    const form = await request.formData()
    const out: Record<string, unknown> = {}
    for (const [k, v] of form.entries()) if (typeof v === 'string') out[k] = v
    return out
  }
  const text = await request.text()
  if (!text.trim()) return {}
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw badRequest('เนื้อหาไม่ใช่ JSON ที่ถูกต้อง')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw badRequest('เนื้อหาต้องเป็น JSON object')
  return data as Record<string, unknown>
}

/** true · "true" · "1" · "on" → true */
export function truthy(v: unknown): boolean {
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') return ['true', '1', 'on', 'yes'].includes(v.trim().toLowerCase())
  return false
}

export type IdContext = { params: Promise<{ id: string }> }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** id ของรายการ (uuid) · รูปแบบผิด → 404 */
export async function itemId(ctx: IdContext): Promise<string> {
  const { id } = await ctx.params
  if (!UUID_RE.test(id)) throw notFound()
  return id.toLowerCase()
}
