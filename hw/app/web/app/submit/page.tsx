import { CAN } from '@/app/api/_lib/session'
import Forbidden from '@/components/Forbidden'
import SubmitForm from '@/components/SubmitForm'
import { requirePageUser } from '@/components/page-session'

export const metadata = { title: 'ส่งงาน · SupportTriage' }

export default async function SubmitPage() {
  const user = await requirePageUser(CAN.submit, '/submit')
  if (!user) return <Forbidden />
  return (
    <section className="card">
      <h1>ส่งงาน · หน่วยงาน {user.unit}</h1>
      <p className="muted">
        ใส่ข้อความลูกค้า 1 บรรทัดต่อ 1 รายการ · ชุดละไม่เกิน 30 บรรทัด · บรรทัดละไม่เกิน 500 ตัวอักษร · ชุดด่วนไม่เกิน 5 บรรทัด
      </p>
      <SubmitForm />
    </section>
  )
}
