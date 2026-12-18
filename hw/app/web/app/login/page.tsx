import LoginForm from '@/components/LoginForm'

export const metadata = { title: 'เข้าสู่ระบบ · SupportTriage' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams
  // รับเฉพาะเส้นทางภายในเว็บ (กัน open redirect)
  const safeNext = typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : ''
  return (
    <section className="card narrow">
      <h1>เข้าสู่ระบบ</h1>
      <LoginForm next={safeNext} />
    </section>
  )
}
