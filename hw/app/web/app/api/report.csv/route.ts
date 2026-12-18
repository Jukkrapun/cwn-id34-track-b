// GET /api/report.csv = GET /api/report/csv (ชื่อตาม DESIGN 9.4)
import { GET as csv } from '../report/csv/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const GET = csv
