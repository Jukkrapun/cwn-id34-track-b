// สิทธิ์ของหน้าเว็บ (G12 · FR-21): ยังไม่ล็อกอิน → พากลับ /login · ล็อกอินแล้วแต่ไม่มีสิทธิ์ → 403
// API ตรวจสิทธิ์เองในทุก route (401/403) จึงไม่ผ่าน middleware นี้

import { NextResponse, type NextRequest } from 'next/server'
import { PAGE_ROLES, SESSION_COOKIE, verifySession } from './app/api/_lib/session'

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname
  const rule = PAGE_ROLES.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))
  if (!rule) return NextResponse.next()

  const user = await verifySession(request.cookies.get(SESSION_COOKIE)?.value)
  if (!user) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`
    return NextResponse.redirect(url)
  }
  if (!rule[1].includes(user.role)) {
    return new NextResponse(
      `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>403 · ไม่มีสิทธิ์</title></head>` +
        `<body><main data-testid="forbidden"><h1>403 · ไม่มีสิทธิ์</h1>` +
        `<p>บัญชีนี้ไม่มีสิทธิ์เปิดหน้านี้</p><p><a href="/">กลับหน้าแรก</a></p></main></body></html>`,
      { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
    )
  }
  return NextResponse.next()
}

export const config = {
  matcher: ['/submit/:path*', '/results/:path*', '/items/:path*', '/report/:path*', '/telemetry/:path*'],
}
