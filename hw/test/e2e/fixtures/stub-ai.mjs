// Test-only OpenAI-compatible upstream for TC-G5-3 and TC-SYS-4 (DESIGN 6.2 contract).
// Behaviour is chosen by words in the last user message:
//   stub-broken  → closes the connection after the first content chunk (no [DONE])
//   stub-badjson → streams text that is not JSON, then [DONE]
//   stub-slow58  → normal answer, but [DONE] only at 58 s after the request
//   stub-slow62  → normal answer, but [DONE] only at 62 s after the request
//   otherwise    → same as the mock: [[CAT:conf:len]] prefix or ORDER/90/120
// GET /_log returns every request seen (path, authorization, user content).
import http from 'node:http';

const PORT = Number(process.env.PORT || 8090);
const FIRST = { ACCOUNT: 'create_account', ORDER: 'cancel_order', REFUND: 'check_refund_policy', CONTACT: 'contact_customer_service',
  INVOICE: 'check_invoice', PAYMENT: 'check_payment_methods', FEEDBACK: 'complaint', DELIVERY: 'delivery_options',
  SHIPPING: 'change_shipping_address', SUBSCRIPTION: 'newsletter_subscription', CANCEL: 'check_cancellation_fee' };
const log = [];

function chunk(id, content, logprob = 0) {
  return { id, choices: [{ index: 0, delta: { content }, logprobs: { content: [{ token: content, logprob, top_logprobs: [] }] } }] };
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/_log') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(log));
  }
  if (req.method === 'GET' && req.url === '/health') { res.writeHead(200); return res.end('ok'); }
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const t0 = Date.now();
    let body = {};
    try { body = JSON.parse(raw); } catch { /* ignore */ }
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const user = String(msgs.length ? msgs[msgs.length - 1].content : '');
    log.push({ t: new Date().toISOString(), method: req.method, path: req.url, authorization: req.headers.authorization || null,
      attempt: req.headers['x-attempt'] || null, user });
    if (req.url !== '/v1/chat/completions') { res.writeHead(404); return res.end(); }
    const m = user.match(/^\[\[([A-Z_]+):(\d{1,3}):(\d{1,4})\]\] /);
    const cat = m ? m[1] : 'ORDER';
    const conf = m ? Number(m[2]) : 90;
    const len = m ? Number(m[3]) : 120;
    const id = 'stub-' + t0;
    const timers = [];
    let closed = false;
    res.on('close', () => { closed = true; timers.forEach(clearTimeout); });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Upstream': 'stub-ai:8090',
      'X-Request-Id': [...Array(32)].map(() => Math.floor(Math.random() * 16).toString(16)).join('') });
    const send = (obj) => { if (!closed) res.write(`data: ${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n\n`); };
    const parts = [];
    if (user.includes('stub-badjson')) {
      parts.push(chunk(id, 'this is not json at all'));
    } else {
      const lp = conf >= 100 ? 0 : Math.log((conf + 0.5) / 100);
      parts.push(chunk(id, '{"category": "'), chunk(id, cat, lp), chunk(id, '", "intent": "'), chunk(id, FIRST[cat] || 'unknown'), chunk(id, '", "reply": "'));
      for (let i = 0; i < len; i += 10) parts.push(chunk(id, 'x'.repeat(Math.min(10, len - i))));
      parts.push(chunk(id, '"}'));
    }
    const finish = () => {
      send({ id, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
      send({ id, choices: [], usage: { prompt_tokens: 10, completion_tokens: parts.length, total_tokens: parts.length + 10 } });
      send('[DONE]');
      if (!closed) res.end();
    };
    let i = 0;
    const step = () => {
      if (closed) return;
      if (i < parts.length) {
        send(parts[i++]);
        if (user.includes('stub-broken') && i >= 2) { res.socket.destroy(); return; }
        timers.push(setTimeout(step, 20));
        return;
      }
      const hold = user.includes('stub-slow58') ? 58_000 : user.includes('stub-slow62') ? 62_000 : 0;
      const wait = Math.max(0, t0 + hold - Date.now());
      timers.push(setTimeout(finish, wait));
    };
    timers.push(setTimeout(step, 50));
  });
});
server.listen(PORT, '0.0.0.0');
