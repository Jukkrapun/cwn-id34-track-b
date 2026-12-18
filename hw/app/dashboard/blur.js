// เบลออีเมล · ยอดเงิน · API key บนหน้า Vast.ai ก่อนจับภาพ (capture.py ฉีดสคริปต์นี้ทุกหน้า)
// - ฉีด CSS (class .hw-blur + selector ที่ชื่อบอกว่าเป็นยอดเงิน/อีเมล/คีย์) และ MutationObserver
//   เพื่อเบลอโหนดที่ SPA วาดใหม่ทันที
// - ราคาต่อชั่วโมง (เช่น $0.452/hr) ไม่เบลอ เพราะช่องที่ 1 ต้องเห็นค่าเช่าต่อชั่วโมง
// - window.__hwBlur.verify() คืนรายการจุดที่ยังไม่ถูกเบลอ (ไม่คืนข้อความลับ) · ต้องว่างก่อนจับภาพ
(() => {
  if (window.__hwBlur) return;
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
  const KEY = /\b[0-9a-fA-F]{32,}\b|\b[A-Za-z0-9_\-]{40,}\b/;
  const MONEY = /(?:\$|USD\s?)\s?-?\d[\d,]*(?:\.\d+)?/g;
  const HOURLY = /^\s*(?:\/\s*(?:hr|hour|h)\b|per\s+hour)/i;
  const CSS = `
    .hw-blur, [class*="balance" i], [class*="credit" i], [class*="email" i], [class*="api-key" i],
    [class*="apikey" i], [class*="api_key" i], [data-testid*="balance" i], [data-testid*="credit" i],
    [data-testid*="email" i], input[type="password"] { filter: blur(9px) !important; }`;

  function addCss() {
    if (document.getElementById('hw-blur-css') || !document.head) return;
    const st = document.createElement('style');
    st.id = 'hw-blur-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function hourlyAfter(text, idx, len) {
    return HOURLY.test(text.slice(idx + len, idx + len + 14));
  }

  function sensitive(t, ctx) {
    if (EMAIL.test(t) || KEY.test(t)) return true;
    MONEY.lastIndex = 0;
    let m;
    while ((m = MONEY.exec(t))) {
      const i = ctx.indexOf(m[0]);
      if (!hourlyAfter(t, m.index, m[0].length) && !(i >= 0 && hourlyAfter(ctx, i, m[0].length))) return true;
    }
    return false;
  }

  function blurred(el) {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (e.classList && e.classList.contains('hw-blur')) return true;
      const f = getComputedStyle(e).filter;
      if (f && f.includes('blur')) return true;
    }
    return false;
  }

  function each(root, fn) {
    if (!root) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const node = w.currentNode, el = node.parentElement;
      const t = node.textContent;
      if (!el || !t || !t.trim() || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) continue;
      const ctx = ((el.parentElement || el).textContent || '').slice(0, 600);
      if (sensitive(t, ctx)) fn(el);
    }
    const fields = root.querySelectorAll ? root.querySelectorAll('input, textarea') : [];
    for (const f of fields) {
      const v = f.value || '';
      if (f.type === 'password' || EMAIL.test(v) || KEY.test(v) || /\$\s?\d/.test(v)) fn(f);
    }
  }

  function scan(root) {
    addCss();
    let n = 0;
    each(root || document.body, (el) => {
      if (el.classList.contains('hw-blur')) return;
      el.classList.add('hw-blur');
      el.style.setProperty('filter', 'blur(9px)', 'important');  // ใช้ได้แม้ CSP บล็อก <style>
      n++;
    });
    return n;
  }

  function verify() {
    scan(document.body);
    const leaks = [];
    each(document.body, (el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (!blurred(el)) leaks.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`);
    });
    return leaks;
  }

  window.__hwBlur = {scan, verify, count: () => document.querySelectorAll('.hw-blur').length};
  const start = () => {
    scan(document.body);
    new MutationObserver((muts) => {
      for (const m of muts) {
        for (const nd of m.addedNodes) scan(nd.nodeType === 1 ? nd : nd.parentElement);
        if (m.type === 'characterData' && m.target.parentElement) scan(m.target.parentElement);
      }
    }).observe(document.documentElement, {childList: true, subtree: true, characterData: true});
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
