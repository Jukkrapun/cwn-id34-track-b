// POST /api/logout = POST /api/auth/logout (ชื่อตาม DESIGN 9.4)
import { POST as handler } from '../auth/logout/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const POST = handler
