// POST /api/items/<id>/override = POST /api/results/<id>/override (ชื่อตาม DESIGN 9.4)
import { POST as override } from '../../../results/[id]/override/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const POST = override
