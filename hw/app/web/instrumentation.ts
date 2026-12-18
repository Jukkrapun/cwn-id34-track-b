// Next.js เรียก register() ครั้งเดียวตอนเริ่ม server · Dispatcher รันเป็น background loop ใน process ของ web (DESIGN 1)
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startDispatcher } = await import('./dispatcher')
    startDispatcher()
  }
}
