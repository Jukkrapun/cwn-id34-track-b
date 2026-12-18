// SSE relay ใน process เดียวกับ Dispatcher (DESIGN 7.6)
// เก็บ EventEmitter ไว้บน globalThis เพราะ instrumentation.ts (Dispatcher) กับ route handler ถูก bundle แยกกัน
// ตัวแปรระดับโมดูลจึงไม่ใช่ตัวเดียวกัน · ทุกฝ่ายต้องใช้ globalThis.__triageBus
//
// ช่องสัญญาณ:
//   `item:<id>`  payload {type:'delta', text} | {type:'ttft', ttft_ms} | {type:'final', status, ...}
//                        | {type:'snapshot', reply_draft} (เริ่มความพยายามใหม่ · แทนข้อความทั้งก้อน)
//   'outbox'     มีชุดใหม่เข้าคิว (ปลุก slot ที่รออยู่)
//   'dispatcher' {paused: boolean}
//   'reset'      POST /api/test/reset ล้างทุกรายการ → ปิด stream ที่เปิดค้าง

export { bus, type StreamEvent as ItemEvent } from '@/lib/stream-bus'
