// GET /api/items = GET /api/results (ชื่อตาม DESIGN 9.4)
import { GET as results } from '../results/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const GET = results
