// SSE relay ฝั่ง Dispatcher (DESIGN 7.6) · ใช้ EventEmitter ตัวเดียวกับ app/api/_lib/bus.ts (globalThis.__triageBus)
// instrumentation.ts กับ route handler ถูก bundle แยกกันแต่รันใน process เดียว (web 1 replica) จึงต้องเก็บไว้ที่ globalThis
// ช่อง item:<id> → GET /api/items/<id>/stream ส่งต่อถึงเบราว์เซอร์ · outbox / dispatcher ปลุกการหยิบ · reset ล้างทุกรายการ

import { EventEmitter } from 'node:events'
import type { FinalStatus } from './rules'

export type StreamEvent =
  /** เริ่มความพยายามใหม่ · แทนคำตอบร่างทั้งก้อน */
  | { type: 'snapshot'; reply_draft: string; status: string; ttft_ms: number | null; attempts: number }
  /** ตัวอักษรของ reply ที่ถอดจาก JSON แล้ว · ต่อท้าย reply-draft */
  | { type: 'delta'; text: string }
  | { type: 'ttft'; ttft_ms: number }
  /** หลังบันทึกสถานะสุดท้ายลงฐานข้อมูลแล้ว */
  | { type: 'final'; status: FinalStatus; ttft_ms: number | null; attempts: number; error: string | null }

const g = globalThis as typeof globalThis & { __triageBus?: EventEmitter }

export const bus: EventEmitter = (g.__triageBus ??= new EventEmitter().setMaxListeners(0))

export function publish(itemId: string, event: StreamEvent): void {
  bus.emit(`item:${itemId}`, event)
}
