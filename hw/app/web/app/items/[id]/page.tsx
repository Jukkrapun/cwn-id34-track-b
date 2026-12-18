// /items/<id> · สิทธิ์เหมือนหน้าผล · คำตอบร่างสตรีมผ่าน EventSource (ItemDetail) · ประวัติการแก้ผล · ความพยายามที่ส่ง

import { notFound } from 'next/navigation'
import { ApiError } from '@/app/api/_lib/http'
import { itemDetail } from '@/app/api/_lib/items'
import { CAN } from '@/app/api/_lib/session'
import Forbidden from '@/components/Forbidden'
import ItemDetail, { type DetailItem } from '@/components/ItemDetail'
import { requirePageUser } from '@/components/page-session'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'รายละเอียดรายการ · SupportTriage' }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface OverrideRow {
  id: number
  from_status: string
  to_status: string
  reason: string
  reviewer: string
  created_at: string
}

interface AttemptRow {
  n: number
  t_send: string | null
  t_first: string | null
  t_end: string | null
  http_status: number | null
  x_upstream: string | null
  request_id: string | null
  error: string | null
}

const fmt = (t: string | null) => (t ? new Date(t).toISOString().replace('T', ' ').replace(/\.(\d{3})Z$/, '.$1Z') : '')

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await requirePageUser(CAN.view, `/items/${id}`)
  if (!user) return <Forbidden />
  if (!UUID_RE.test(id)) notFound()

  let detail: Awaited<ReturnType<typeof itemDetail>>
  try {
    detail = await itemDetail(user, id.toLowerCase())
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <Forbidden />
    if (e instanceof ApiError && e.status === 404) notFound()
    throw e
  }
  const { overrides, attempt_log, ...rest } = JSON.parse(JSON.stringify(detail)) as {
    overrides: OverrideRow[]
    attempt_log: AttemptRow[]
  } & DetailItem

  return (
    <section>
      <p>
        <a href="/results">← กลับหน้าผล</a>
      </p>
      <ItemDetail
        item={rest}
        canOverride={user.role === 'reviewer'}
        canResubmit={user.role === 'submitter'}
      />

      <div className="card">
        <h2>ประวัติการแก้ผล</h2>
        {overrides.length === 0 ? (
          <p className="muted" data-testid="override-history-empty">
            ยังไม่มีการแก้ผล
          </p>
        ) : (
          <table data-testid="override-history">
            <thead>
              <tr>
                <th>เวลา (UTC)</th>
                <th>จาก</th>
                <th>เป็น</th>
                <th>ผู้แก้</th>
                <th>เหตุผล</th>
              </tr>
            </thead>
            <tbody>
              {overrides.map((o) => (
                <tr
                  key={o.id}
                  data-testid="override-history-row"
                  data-from-status={o.from_status}
                  data-to-status={o.to_status}
                  data-reviewer={o.reviewer}
                >
                  <td>{fmt(o.created_at)}</td>
                  <td>{o.from_status}</td>
                  <td>{o.to_status}</td>
                  <td>{o.reviewer}</td>
                  <td className="text">{o.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>การส่งไปประมวลผล</h2>
        {attempt_log.length === 0 ? (
          <p className="muted">ยังไม่ถูกส่ง</p>
        ) : (
          <table data-testid="attempt-log">
            <thead>
              <tr>
                <th className="num">ครั้งที่</th>
                <th>ส่ง</th>
                <th>chunk แรก</th>
                <th>จบ</th>
                <th className="num">HTTP</th>
                <th>X-Upstream</th>
                <th>X-Request-Id</th>
                <th>ข้อผิดพลาด</th>
              </tr>
            </thead>
            <tbody>
              {attempt_log.map((a) => (
                <tr key={a.n} data-testid="attempt-row" data-n={a.n} data-http-status={a.http_status ?? ''}>
                  <td className="num">{a.n}</td>
                  <td>{fmt(a.t_send)}</td>
                  <td>{fmt(a.t_first)}</td>
                  <td>{fmt(a.t_end)}</td>
                  <td className="num">{a.http_status ?? ''}</td>
                  <td>{a.x_upstream ?? ''}</td>
                  <td className="muted">{a.request_id ?? ''}</td>
                  <td>{a.error ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
