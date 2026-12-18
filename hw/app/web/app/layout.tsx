import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import BuildStamp from '@/components/BuildStamp'
import NavBar from '@/components/NavBar'
import { pageUser } from '@/components/page-session'
import './globals.css'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'SupportTriage',
  description: 'คัดแยกข้อความลูกค้าและร่างคำตอบ',
  icons: { icon: '/logo.png' },
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await pageUser()
  return (
    <html lang="th">
      <body>
        <NavBar user={user} />
        <main className="content">{children}</main>
        <BuildStamp />
      </body>
    </html>
  )
}
