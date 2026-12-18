'use client'

// รายละเอียดรายการ + คำตอบร่างแบบสตรีม (DESIGN 7.6)
// EventSource /api/items/<id>/stream: snapshot = แทนข้อความทั้งก้อน · delta = ต่อท้าย · ttft = ตั้ง data-ttft-ms
// final = สถานะสุดท้าย → es.close() (ไม่งั้น EventSource ต่อใหม่เอง) แล้ว router.refresh() ให้ประวัติ/ความพยายามเป็นค่าล่าสุด

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import type { ItemRow } from '@/app/api/_lib/items'
import OverrideDialog from './OverrideDialog'

export type DetailItem = ItemRow & { reply_draft: string | null; customer_text?: string | null; text_len?: number | null }

const FINAL = new Set(['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'])

const posInt = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

export default function ItemDetail({
  item,
  canOverride,
  canResubmit,
}: {
  item: DetailItem
  canOverride: boolean
  canResubmit: boolean
}) {
  const router = useRouter()
  const [draft, setDraft] = useState(item.reply_draft ?? '')
  const [ttft, setTtft] = useState<number | null>(posInt(item.ttft_ms))
  const [status, setStatus] = useState(item.status)
  const [original, setOriginal] = useState(item.original_status ?? '')
  const [attempts, setAttempts] = useState(item.attempts)
  const [live, setLive] = useState(!FINAL.has(item.status))
  const [editing, setEditing] = useState(false)
  const [resubmitMsg, setResubmitMsg] = useState('')
  const [resubmitErr, setResubmitErr] = useState('')

  // ค่าใหม่จากเซิร์ฟเวอร์หลัง router.refresh() (เช่น หลังแก้ผล)
  useEffect(() => {
    setStatus(item.status)
    setOriginal(item.original_status ?? '')
    setAttempts(item.attempts)
    if (FINAL.has(item.status)) {
      if (item.reply_draft) setDraft(item.reply_draft)
      const t = posInt(item.ttft_ms)
      if (t) setTtft(t)
    }
  }, [item.status, item.original_status, item.attempts, item.reply_draft, item.ttft_ms])

  useEffect(() => {
    if (FINAL.has(item.status)) return
    const es = new EventSource(`/api/items/${item.id}/stream`)
    let done = false
    const data = (e: Event) => {
      try {
        return JSON.parse((e as MessageEvent).data ?? '{}')
      } catch {
        return {}
      }
    }
    es.addEventListener('snapshot', (e) => {
      const d = data(e)
      if (typeof d.reply_draft === 'string') setDraft(d.reply_draft)
      if (typeof d.status === 'string') setStatus(d.status)
      if (typeof d.attempts === 'number') setAttempts(d.attempts)
      setTtft(posInt(d.ttft_ms))
    })
    es.addEventListener('delta', (e) => {
      const d = data(e)
      if (typeof d.text === 'string' && d.text) {
        setDraft((prev) => prev + d.text)
        setStatus((s) => (s === 'QUEUED' ? 'PROCESSING' : s))
      }
    })
    es.addEventListener('ttft', (e) => {
      const t = posInt(data(e).ttft_ms)
      if (t) setTtft(t)
    })
    es.addEventListener('final', (e) => {
      done = true
      es.close()
      const d = data(e)
      if (typeof d.reply_draft === 'string') setDraft(d.reply_draft)
      if (typeof d.status === 'string') setStatus(d.status)
      if (typeof d.original_status === 'string') setOriginal(d.original_status)
      if (typeof d.attempts === 'number') setAttempts(d.attempts)
      const t = posInt(d.ttft_ms)
      if (t) setTtft(t)
      setLive(false)
      router.refresh()
    })
    es.onerror = () => {
      // 401/403/404 หรือเซิร์ฟเวอร์ปิดถาวร → EventSource เป็น CLOSED และไม่ต่อใหม่
      if (es.readyState === EventSource.CLOSED && !done) setLive(false)
    }
    return () => {
      done = true
      es.close()
    }
    // เปิด stream ครั้งเดียวต่อรายการ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])

  async function resubmit() {
    setResubmitErr('')
    setResubmitMsg('')
    const res = await fetch(`/api/items/${item.id}/resubmit`, { method: 'POST' }).catch(() => null)
    const d = res ? await res.json().catch(() => ({})) : {}
    if (!res || !res.ok) {
      setResubmitErr(d.error || 'ส่งใหม่ไม่สำเร็จ')
      return
    }
    setResubmitMsg(`ส่งใหม่แล้วเป็นชุดที่ ${d.batch_id}`)
  }

  return (
    <div className="card" data-testid="item-detail" data-id={item.id}>
      <h1>
        รายการที่ {item.item} · ชุด {item.batch_id}{' '}
        <span
          className={`badge ${status}`}
          data-testid="item-status"
          data-status={status}
          data-original-status={original}
          data-attempts={attempts}
        >
          {status}
        </span>
        {live && <span className="muted" data-testid="item-live"> · กำลังสตรีม</span>}
      </h1>
      <dl className="meta">
        <dt>หน่วยงาน</dt>
        <dd>{item.unit}</dd>
        <dt>ด่วน</dt>
        <dd data-testid="item-urgent" data-urgent={item.urgent ? 'true' : 'false'}>
          {item.urgent ? 'ด่วน' : 'ปกติ'}
        </dd>
        <dt>ข้อความ</dt>
        <dd data-testid="item-text">{item.text}</dd>
        <dt>ป้ายที่ระบบคิด</dt>
        <dd>{original || '—'}</dd>
        <dt>seq · ส่ง</dt>
        <dd>
          {item.seq ?? '—'} · {attempts} ครั้ง
        </dd>
        <dt>upstream · request id</dt>
        <dd>
          {item.upstream ?? '—'} · {item.request_id ?? '—'}
        </dd>
        <dt>หมวด · intent</dt>
        <dd>
          {item.category ?? '—'} · {item.intent ?? '—'}
        </dd>
        <dt>ความมั่นใจ · ความยาวคำตอบ</dt>
        <dd>
          {item.conf_pct ?? '—'}% · {item.reply_len ?? '—'} ตัวอักษร
        </dd>
        <dt>TTFT</dt>
        <dd>{ttft !== null ? `${ttft} ms` : '—'}</dd>
        {item.error && (
          <>
            <dt>ข้อผิดพลาด</dt>
            <dd>{item.error}</dd>
          </>
        )}
      </dl>

      <h2>คำตอบร่าง</h2>
      <div
        className="reply-draft"
        data-testid="reply-draft"
        data-length={draft.length}
        {...(ttft !== null ? { 'data-ttft-ms': String(ttft) } : {})}
      >
        {draft}
      </div>

      <div className="actions">
        {canOverride && (
          <button type="button" data-testid="override-open" onClick={() => setEditing(true)}>
            แก้ผล
          </button>
        )}
        {canResubmit && status === 'ERROR' && (
          <button type="button" data-testid="resubmit" onClick={resubmit}>
            ส่งใหม่
          </button>
        )}
      </div>
      {resubmitMsg && (
        <p className="notice" data-testid="resubmit-ok">
          {resubmitMsg} · <a href="/results">ไปหน้าผล</a>
        </p>
      )}
      {resubmitErr && (
        <p className="error" data-testid="resubmit-error">
          {resubmitErr}
        </p>
      )}
      {editing && (
        <OverrideDialog
          itemId={item.id}
          currentStatus={status}
          onClose={() => setEditing(false)}
          onDone={() => {
            setEditing(false)
            router.refresh()
          }}
        />
      )}
    </div>
  )
}
