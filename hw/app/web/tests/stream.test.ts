import { expect, it, vi } from 'vitest'
import { GET } from '../app/api/items/[id]/stream/route'
import { bus, publish } from '../lib/stream-bus'
import { query } from '../lib/db'

vi.mock('../app/api/_lib/auth', () => ({ requireUser: async () => ({ unit: 'U1' }) }))
vi.mock('../app/api/_lib/items', () => ({
  loadVisibleItem: async () => ({
    unit: 'U1', status: 'PROCESSING', original_status: null, reply_draft: '', ttft_ms: null, attempts: 1,
  }),
}))
vi.mock('../lib/db', () => ({ query: vi.fn() }))

it('SSE resets TTFT and draft on retry, delivers the committed answer and unsubscribes', async () => {
  const id = 'ad3d5f9c-0160-410b-9f52-0482e34ee95c'
  const row = { status: 'OK', original_status: 'OK', attempts: 2, reply_draft: 'new', ttft_ms: 222 }
  vi.mocked(query).mockResolvedValue({ rows: [{ unit: 'U1', ...row }], rowCount: 1,
    command: 'SELECT', oid: 0, fields: [] })
  const response = await GET(new Request('http://localhost/api/items/' + id + '/stream'), {
    params: Promise.resolve({ id }),
  })
  expect(response.status).toBe(200)
  publish(id, { type: 'ttft', ttft_ms: 111 })
  publish(id, { type: 'delta', text: 'old' })
  publish(id, { type: 'snapshot', status: 'PROCESSING', attempts: 2, ttft_ms: null, reply_draft: '' })
  publish(id, { type: 'ttft', ttft_ms: 222 })
  publish(id, { type: 'delta', text: 'new' })
  publish(id, { type: 'final', status: 'OK', attempts: 2, ttft_ms: 222, error: null })
  const body = await response.text()
  expect(bus.listenerCount('item:' + id)).toBe(0)
  expect(body.match(/^event: .+$/gm)).toEqual(
    ['snapshot', 'ttft', 'delta', 'snapshot', 'ttft', 'delta', 'final'].map(e => 'event: ' + e))
  const payloads = [...body.matchAll(/^data: (.+)$/gm)].map(m => JSON.parse(m[1]))
  expect(payloads[3].reply_draft).toBe('')
  expect(payloads[4]).toEqual({ ttft_ms: 222 })
  expect(payloads.at(-1)).toEqual(row)
})
