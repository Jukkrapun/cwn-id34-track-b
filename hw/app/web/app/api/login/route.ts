// POST /api/login = POST /api/auth/login (ชื่อตาม DESIGN 9.4)
import { POST as handler } from '../auth/login/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const POST = handler
