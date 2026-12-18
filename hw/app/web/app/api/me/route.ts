// GET /api/me = GET /api/auth/me (ชื่อตาม DESIGN 9.4)
import { GET as handler } from '../auth/me/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const GET = handler
