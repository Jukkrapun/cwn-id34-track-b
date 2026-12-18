// 403 สำรองเมื่อ server component พบบทบาทไม่ตรง (ปกติ middleware.ts ตอบ 403 ไปก่อนแล้ว)
export default function Forbidden() {
  return (
    <section data-testid="forbidden" className="card">
      <h1>403 · ไม่มีสิทธิ์</h1>
      <p>บัญชีนี้ไม่มีสิทธิ์เปิดหน้านี้</p>
      <p>
        <a href="/">กลับหน้าแรก</a>
      </p>
    </section>
  )
}
