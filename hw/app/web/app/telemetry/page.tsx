// /telemetry · ผู้ดูแลระบบเท่านั้น · P และสถิติ upstream (DESIGN 7.5) · ไม่แสดงข้อความลูกค้า

import { CAN } from '@/app/api/_lib/session'
import Forbidden from '@/components/Forbidden'
import TelemetryView from '@/components/TelemetryView'
import { requirePageUser } from '@/components/page-session'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'สถานะระบบ · SupportTriage' }

export default async function TelemetryPage() {
  const user = await requirePageUser(CAN.telemetry, '/telemetry')
  if (!user) return <Forbidden />
  return (
    <section>
      <h1>สถานะระบบ</h1>
      <TelemetryView />
    </section>
  )
}
