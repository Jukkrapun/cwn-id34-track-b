// GET /api/items/<id>/stream · text/event-stream (DESIGN 7.6) · ตรวจสิทธิ์เหมือนหน้าผล
// event: snapshot {reply_draft, status, ttft_ms, attempts}  ข้อความทั้งก้อน (ส่งตอนเปิด · และเมื่อเริ่มความพยายามใหม่)
//        delta    {text}                                     ต่อท้าย reply-draft
//        ttft     {ttft_ms}                                  ตั้ง data-ttft-ms
//        final    {status, original_status, ttft_ms, attempts, reply_draft}  แล้วปิด
// ทางหลักคือ EventEmitter ของ Dispatcher (globalThis.__triageBus ช่อง item:<id>)
// ทางสำรองคืออ่าน items.reply_draft ทุก 250 ms เมื่อ Dispatcher เงียบ (เช่น final เกิดก่อนเปิด stream)

import { query } from '@/lib/db'
import { FINAL_STATUSES } from '@/lib/rules'
import { requireUser } from '../../../_lib/auth'
import { bus, type ItemEvent } from '../../../_lib/bus'
import { handle, itemId, type IdContext } from '../../../_lib/http'
import { loadVisibleItem } from '../../../_lib/items'
import { CAN } from '../../../_lib/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const POLL_MS = 250
const QUIET_MS = 1000
const HEARTBEAT_MS = 15000

interface StreamRow {
  unit: string
  status: string
  original_status: string | null
  reply_draft: string
  ttft_ms: number | null
  attempts: number
}

const STREAM_COLUMNS = `i.unit, i.status, i.system_status AS original_status, i.reply_draft, i.ttft_ms, i.attempts`
const isFinal = (s: string) => (FINAL_STATUSES as readonly string[]).includes(s)

export const GET = handle(async (request: Request, ctx: IdContext) => {
  const user = await requireUser(request, CAN.view)
  const id = await itemId(ctx)
  const first = await loadVisibleItem<StreamRow>(user, id, STREAM_COLUMNS)
  const channel = `item:${id}`
  const enc = new TextEncoder()

  let cleanup = () => {}
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      let sent = first.reply_draft ?? ''
      let ttftSent = first.ttft_ms !== null && first.ttft_ms > 0
      let lastBusAt = 0
      let polling = false

      const send = (event: string, data: unknown) => {
        if (closed) return
        try {
          controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          close()
        }
      }
      const close = () => {
        if (closed) return
        closed = true
        cleanup()
        try {
          controller.close()
        } catch {}
      }
      const sendTtft = (ms: number | null) => {
        if (ttftSent || ms === null || !(ms > 0)) return
        ttftSent = true
        send('ttft', { ttft_ms: Math.round(ms) })
      }
      const finish = ({ unit: _unit, ...row }: StreamRow) => {
        void _unit
        if (row.reply_draft && row.reply_draft !== sent) {
          if (row.reply_draft.startsWith(sent)) send('delta', { text: row.reply_draft.slice(sent.length) })
          else send('snapshot', { reply_draft: row.reply_draft, status: row.status, ttft_ms: row.ttft_ms, attempts: row.attempts })
          sent = row.reply_draft
        }
        sendTtft(row.ttft_ms)
        send('final', { ...row, reply_draft: sent })
        close()
      }

      const onBus = (evt: ItemEvent) => {
        lastBusAt = Date.now()
        if (evt.type === 'delta' && typeof evt.text === 'string' && evt.text) {
          sent += evt.text
          send('delta', { text: evt.text })
        } else if (evt.type === 'ttft') {
          sendTtft(evt.ttft_ms)
        } else if (evt.type === 'snapshot') {
          const { type: _type, ...snap } = evt
          void _type
          ttftSent = evt.ttft_ms !== null && evt.ttft_ms > 0
          sent = evt.reply_draft
          send('snapshot', { ...snap, reply_draft: sent })
        } else if (evt.type === 'final') {
          // อ่านค่าที่บันทึกแล้วจากฐานข้อมูลเพื่อให้ snapshot/final ตรงกับหน้าผล
          void readRow().then((row) => (row ? finish(row) : close()), close)
        }
      }
      const onReset = () => close()

      const readRow = async (): Promise<StreamRow | null> => {
        const { rows } = await query<StreamRow>(`SELECT ${STREAM_COLUMNS} FROM items i WHERE i.id = $1`, [id])
        return rows[0] ?? null
      }

      const poll = async () => {
        if (closed || polling) return
        polling = true
        try {
          const row = await readRow()
          if (!row) return close() // ถูก reset
          if (isFinal(row.status)) return finish(row)
          sendTtft(row.ttft_ms)
          if (Date.now() - lastBusAt < QUIET_MS) return
          const draft = row.reply_draft ?? ''
          // ฐานข้อมูลตามหลังข้อความที่ได้จาก bus แล้ว → ไม่ย้อนข้อความ
          if (draft === sent || (draft.length < sent.length && sent.startsWith(draft))) return
          if (draft.startsWith(sent)) send('delta', { text: draft.slice(sent.length) })
          else send('snapshot', { reply_draft: draft, status: row.status, ttft_ms: row.ttft_ms, attempts: row.attempts })
          sent = draft
        } catch {
          // ฐานข้อมูลสะดุดชั่วคราว · ลองใหม่รอบถัดไป
        } finally {
          polling = false
        }
      }

      const pollTimer = setInterval(poll, POLL_MS)
      const beatTimer = setInterval(() => {
        if (closed) return
        try {
          controller.enqueue(enc.encode(`: keep-alive\n\n`))
        } catch {
          close()
        }
      }, HEARTBEAT_MS)
      bus.on(channel, onBus)
      bus.on('reset', onReset)
      request.signal.addEventListener('abort', close)
      cleanup = () => {
        clearInterval(pollTimer)
        clearInterval(beatTimer)
        bus.off(channel, onBus)
        bus.off('reset', onReset)
        request.signal.removeEventListener('abort', close)
      }

      controller.enqueue(enc.encode(`retry: 1000\n\n`))
      send('snapshot', {
        reply_draft: sent,
        status: first.status,
        ttft_ms: first.ttft_ms,
        attempts: first.attempts,
      })
      if (isFinal(first.status)) finish(first)
    },
    cancel() {
      cleanup()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
})
