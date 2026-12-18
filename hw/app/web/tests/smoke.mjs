// Browser and API smoke tests. Only inspect rows and NGINX requests from this run.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright'

const baseURL = 'http://127.0.0.1:3430'
const order = '[[ORDER:90:120]] where is it'
const browser = await chromium.launch()

async function api(page, path, data, expected = 200) {
  const response = await page.request.fetch('/api/' + path, {
    method: data === undefined ? 'GET' : 'POST', data, timeout: 10000,
  })
  assert.equal(response.status(), expected, path + ' HTTP ' + response.status())
  return response.json()
}

async function login(username, home) {
  const page = await browser.newPage({ baseURL })
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => console.error(username, error))
  await page.goto('/login')
  const stamp = page.getByTestId('build-stamp')
  assert.equal(await stamp.getAttribute('data-ai-mode'), 'mock')
  assert.equal(await stamp.getAttribute('data-student-tag'), 'hw-34b-cy2t4i')
  await page.getByTestId('login-username').fill(username)
  await page.getByTestId('login-password').fill('Hw-test-pass')
  await page.getByTestId('login-submit').click()
  await page.waitForURL(baseURL + home)
  assert.equal((await api(page, 'me')).user.username, username)
  return page
}

async function submit(page, lines) {
  const batch = await api(page, 'batches', { lines, urgent: false }, 201)
  assert.equal(batch.items, lines.length)
  assert.equal(new Set(batch.ids).size, lines.length)
  return batch
}

async function results(page, batch, start) {
  while (performance.now() - start < 60000) {
    const rows = (await api(page, 'items')).items.filter(r => r.batch_id === batch.batch_id)
    assert.deepEqual(rows.map(r => r.id), batch.ids)
    if (rows.every(r => ['OK','WARN','ALERT','INVALID','ERROR'].includes(r.status))) {
      const elapsed = performance.now() - start
      assert.ok(elapsed < 60000)
      console.log('batch', batch.batch_id, rows.length, 'final in', Math.round(elapsed), 'ms')
      return rows
    }
    await sleep(150)
  }
  throw Error('60 s deadline exceeded for batch ' + batch.batch_id)
}

async function checkDraft(page) {
  await page.getByTestId('submit-text').fill(order)
  const submitted = page.waitForResponse(r => r.url() === baseURL + '/api/batches')
  await page.getByTestId('submit-send').click()
  const response = await submitted
  assert.equal(response.status(), 201)
  const { ids: [id] } = await response.json()
  const stream = page.waitForResponse(r => r.url() === baseURL + '/api/items/' + id + '/stream')
  await page.goto('/items/' + id, { waitUntil: 'domcontentloaded' })
  const draft = page.getByTestId('reply-draft')
  await draft.evaluate(el => {
    window.growth = []
    let last = el.textContent.length
    new MutationObserver(() => {
      const length = el.textContent.length
      const status = document.querySelector('[data-testid=item-status]').dataset.status
      if (status === 'PROCESSING' && length > last) window.growth.push(length)
      last = length
    }).observe(el, { childList: true, subtree: true, characterData: true })
  })
  const sse = await stream
  assert.equal(sse.status(), 200)
  assert.match(sse.headers()['content-type'], /^text\/event-stream/)
  await page.locator('[data-testid=item-status][data-status=OK]').waitFor()
  assert.equal(await draft.textContent(), 'x'.repeat(120))
  const growth = await page.evaluate(() => window.growth)
  assert.ok(growth.length >= 3, 'draft lengths ' + growth)
  const ttft = await draft.getAttribute('data-ttft-ms')
  assert.match(ttft, /^[1-9]\d*$/)
  console.log('SSE draft lengths during PROCESSING', growth.join(','), 'TTFT', ttft, 'ms')
  return id
}

async function bulk(page, count, failover) {
  const start = performance.now()
  const batch = await submit(page, Array.from({length: count}, (_, i) => order + ' ' + i))
  const rows = await results(page, batch, start)
  const log = await readFile(new URL('../../logs/nginx_access.log', import.meta.url), 'utf8')
  const requests = new Map(log.trim().split('\n').map(line => {
    const [id, , upstream, , , status, method, path, tag] = line.split('|')
    return [id, [upstream, status, method, path, tag]]
  }))
  assert.equal(new Set(rows.map(r => r.request_id)).size, count)
  const counts = new Map()
  for (const r of rows) {
    assert.equal(r.status, 'OK')
    assert.match(r.request_id, /^[a-f0-9]{32}$/)
    assert.deepEqual(requests.get(r.request_id),
      [r.upstream, '200', 'POST', '/v1/chat/completions', 'hw-34b-cy2t4i'])
    const address = r.upstream.split(', ').at(-1)
    counts.set(address, (counts.get(address) ?? 0) + 1)
  }
  assert.deepEqual([...counts.keys()].map(a => a.split(':').at(-1)).sort(),
    failover ? ['8001'] : ['8001', '8002'])
  console.log('NGINX', Object.fromEntries(counts))
  return counts
}

async function normal(staff) {
  const [other, reviewer, admin] = await Promise.all([
    login('staff2', '/submit'), login('reviewer1', '/results'), login('admin1', '/telemetry'),
  ])
  await api(other, 'login', { username: 'staff2', password: 'incorrect' }, 401)
  await api(other, 'login', { username: 'staff2', password: 'Hw-test-pass' })
  console.log('logins 4/4, incorrect password rejected')
  const id = await checkDraft(staff)
  await api(other, 'items/' + id, undefined, 403)
  await api(other, 'items/' + id + '/stream', undefined, 403)
  await api(admin, 'batches', { text: order }, 403)
  assert.equal((await staff.request.get('/telemetry')).status(), 403)
  const path = 'items/' + id + '/override'
  await api(admin, path, { status: 'WARN', reason: '1234567890' }, 403)
  await api(reviewer, path, { status: 'WARN', reason: '123456789' }, 400)
  const edit = await api(reviewer, path, { status: 'WARN', reason: '1234567890' })
  assert.equal(edit.item.original_status, 'OK')
  assert.equal(edit.item.status, 'WARN')
  console.log('role and unit restrictions, override and original status OK')

  const cases = [
    ...[74,75,76].map(c => '[[REFUND:' + c + ':120]] refund please'),
    ...[59,60,61].map(c => '[[ORDER:' + c + ':120]] where is it'),
    ...[19,20,21].map(n => '[[ORDER:90:' + n + ']] where is it'),
    'help', 'helps', 'help!!', '[[UNKNOWN:90:120]] where is it',
    '[[PAYMENT:90:10]] card declined', '[[REFUND:90:120]] hi',
    'fail2 where is it', 'poison where is it', order,
  ]
  const start = performance.now()
  const batch = await submit(staff, cases)
  const rows = await results(staff, batch, start)
  const expected = ['WARN','ALERT','ALERT', 'WARN','OK','OK', 'WARN','OK','OK',
    'INVALID','OK','OK','INVALID', 'ALERT','INVALID', 'OK','ERROR','OK']
  assert.deepEqual(rows.map(r => r.status), expected)
  assert.deepEqual(rows.slice(-3).map(r => r.attempts), [3,3,1])
  await staff.goto('/results')
  const displayed = await staff.locator('[data-testid=result-row][data-batch="' + batch.batch_id + '"]')
    .evaluateAll(els => els.map(el => el.dataset.status))
  assert.deepEqual(displayed, expected)
  console.log('R1–R4, G7, retries and results table', displayed.join(' '))
  await reviewer.goto('/report')
  const csv = await reviewer.request.get(await reviewer.getByTestId('report-export-csv').getAttribute('href'))
  assert.equal(csv.status(), 200)
  const lines = await reviewer.getByTestId('report-row').evaluateAll(els => els.map(el =>
    ['date','unit','total','nOk','nWarn','nAlert','nInvalid','nError','okRate'].map(k => el.dataset[k]).join(',')))
  assert.equal(lines.length, 2)
  assert.deepEqual((await csv.text()).trim().split('\n'),
    ['date,unit,total,ok,warn,alert,invalid,error,ok_rate', ...lines])
  console.log('report and CSV agree')

  const counts = await bulk(staff, 30, false)
  await admin.reload()
  await admin.getByTestId('telemetry-pending').waitFor()
  const live = await admin.getByTestId('upstream-row').evaluateAll(els =>
    Object.fromEntries(els.map(el => [el.dataset.upstream, Number(el.dataset.count)])))
  for (const [address, count] of counts) assert.ok(live[address] >= count)
  console.log('telemetry', live)
}

try {
  const health = await fetch(baseURL + '/api/health')
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), {status:'ok'})
  const staff = await login('staff1', '/submit')
  if (process.argv[2] === 'normal') await normal(staff)
  else if (process.argv[2] === 'failover') await bulk(staff, 20, true)
  else throw Error('Run scripts/smoke.sh')
  console.log(process.argv[2], 'PASS')
} finally {
  await browser.close()
}
