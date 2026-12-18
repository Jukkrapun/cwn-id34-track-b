// GET /api/results/<id> = GET /api/items/<id>
import { GET as detail } from '../../items/[id]/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const GET = detail
