// POST /api/batches = POST /api/submit (ชื่อตาม DESIGN 7.1 · 9.4)
import { POST as submit } from '../submit/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const POST = submit
