import { redirect } from 'next/navigation'
import { homeFor } from '@/app/api/_lib/session'
import { pageUser } from '@/components/page-session'

export default async function Home() {
  const user = await pageUser()
  redirect(user ? homeFor(user.role) : '/login')
}
