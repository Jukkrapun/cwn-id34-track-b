# Exploration Log · SupportTriage (แทร็ก B ข้อ 5 · `hw-34b-cy2t4i`)

ขั้น D1 · บันทึกการสำรวจตาม [CHARTERS.md](CHARTERS.md) · ทุก Charter เขียน **ผลที่คาดก่อน** แล้วจึงเป็นผลที่พบ ข้อสังเกต และคำถาม

## สภาพแวดล้อมที่สำรวจ

| เรื่อง | ค่า |
|---|---|
| วันที่ | 18 ธันวาคม 2026 เวลา 15:36–15:45 น. (Asia/Bangkok) · Windows 11 · Docker Desktop |
| การเปิดระบบ | `cd hw/app; Copy-Item .env.example .env; docker compose -p supporttriage34 up -d --build` → `GET /api/health` ได้ 200 `{"status":"ok"}` |
| ค่าใน `.env` | ค่าเริ่มต้นของ `.env.example` (`AI_MODE=mock` · `BUG_MODE=0` · `MOCK_DELAY_MS=200` · `DISPATCH_CONCURRENCY=8`) |
| build-stamp | `hw-34b-cy2t4i · mock · 0315db9 · <เวลา UTC>` |
| เครื่องมือ | `playwright-cli` (Chromium) · `curl` ใน Git Bash · `python` สร้าง JSON · `docker exec` |
| การล็อก | ถือ `.stack-lock` (owner `B`) ตลอดการสำรวจ ~10 นาที · ปิดด้วย `docker compose -p supporttriage34 down` (คง volume) ลบ `hw/app/.env` แล้วปล่อยล็อก |
| ข้อห้าม | ไม่ได้เปิด `hw/docs/BUGS-SECRET.md` และไม่ได้อ่านโค้ดของเว็บ |

ฟังก์ชันช่วยใน Git Bash ที่ใช้ซ้ำในหลาย Charter (รันจาก `hw/test/.work/` ซึ่งลบแล้วหลังสำรวจ)

```bash
B=http://127.0.0.1:3430; K='X-Test-Key: hw-test-key'
curl -s -X POST -H "$K" $B/api/test/reset                                   # ทุกครั้งก่อนเริ่มสถานการณ์ใหม่
curl -s -c s1.txt -H 'Content-Type: application/json' \
     -d '{"username":"staff1","password":"Hw-test-pass"}' $B/api/login       # ทำแบบเดียวกันได้ s2.txt r.txt a.txt
mk()   { python -c "import json,sys; n=int(sys.argv[1]); u=sys.argv[2]=='1'; print(json.dumps({'lines':['[[ORDER:90:120]] queued %02d'%i for i in range(1,n+1)],'urgent':u}))" $1 $2; }
post() { curl -s -b s1.txt -o /tmp/r.txt -D /tmp/h.txt -w '%{http_code}' -H 'Content-Type: application/json' -d @- $B/api/batches; echo " $(cat /tmp/r.txt) $(grep -i retry-after /tmp/h.txt)"; }
```

ภาพหน้าจออยู่ที่ `hw/test/evidence/exploration/` (PNG ทุกไฟล์ < 140 KB ไม่มี key หรือรหัสผ่านในภาพ)

---

## CH-1 · การเข้าสู่ระบบและสิทธิ์

**ผลที่คาด (เขียนก่อนสำรวจ)**
1. รหัสผิด → อยู่หน้า `/login` · `login-error` มีข้อความ · ไม่มี session cookie
2. รหัสถูก → `staff1` ไป `/submit` · `reviewer1` ไป `/results` · `admin1` ไป `/telemetry`
3. ยังไม่ล็อกอินเปิด `/results` → ถูกพากลับ `/login` · `GET /api/items` → 401
4. `staff1` เปิด `/telemetry` และ `/report` → 403 · `admin1` เรียก `GET /api/items` และ `POST /api/batches` → 403 · `reviewer1` `POST /api/batches` → 403
5. `staff2` ไม่เห็นรายการของ `U1` ทั้งใน `/api/items` · `GET /api/items/<id>` · `GET /api/items/<id>/stream`
6. ทุกหน้ามี `build-stamp` ที่มี `hw-34b-cy2t4i` และ `mock`

**คำสั่งที่รัน**

```bash
playwright-cli open http://127.0.0.1:3430/login
playwright-cli fill '[data-testid=login-username]' staff1
playwright-cli fill '[data-testid=login-password]' wrong-pass
playwright-cli click '[data-testid=login-submit]'
playwright-cli eval "() => ({url: location.href, err: document.querySelector('[data-testid=login-error]')?.textContent, cookie: document.cookie})"
playwright-cli screenshot --filename=../evidence/exploration/ch1-login-error.png
playwright-cli fill '[data-testid=login-password]' Hw-test-pass
playwright-cli click '[data-testid=login-submit]'
playwright-cli eval "() => location.href"
playwright-cli click '[data-testid=logout]'
playwright-cli goto http://127.0.0.1:3430/results ; playwright-cli eval "() => location.pathname"
# staff1 ล็อกอินใหม่แล้ว
playwright-cli goto http://127.0.0.1:3430/telemetry ; playwright-cli eval "() => location.pathname + ' | ' + document.title"
playwright-cli goto http://127.0.0.1:3430/report    ; playwright-cli eval "() => location.pathname + ' | ' + document.querySelector('main')?.innerText.slice(0,80)"
curl -s -o /dev/null -w '%{http_code}\n' -b s1.txt $B/api/report       # staff1
curl -s -o /dev/null -w '%{http_code}\n' $B/api/items                  # ไม่ล็อกอิน
curl -s -o /dev/null -w '%{http_code}\n' -b s1.txt $B/api/telemetry
curl -s -o /dev/null -w '%{http_code}\n' -b a.txt  $B/api/items        # admin1
curl -s -o /dev/null -w '%{http_code}\n' -b a.txt  -H 'Content-Type: application/json' -d '{"lines":["helps"]}' $B/api/batches
curl -s -o /dev/null -w '%{http_code}\n' -b r.txt  -H 'Content-Type: application/json' -d '{"lines":["helps"]}' $B/api/batches
curl -s -b s2.txt $B/api/items                                          # staff2 หลัง staff1 ส่ง 7 รายการ
curl -s -o /dev/null -w '%{http_code}\n' -b s2.txt $B/api/items/<U1-id>
curl -s -m 3 -o /dev/null -w '%{http_code}\n' -b s2.txt $B/api/items/<U1-id>/stream
```

**ผลที่พบ**
1. รหัสผิด: URL ยังเป็น `/login` · `login-error` = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" · `document.cookie` ว่าง (ภาพ `ch1-login-error.png`)
2. `POST /api/login` คืน `home`: `staff1` → `/submit` · `reviewer1` → `/results` · `admin1` → `/telemetry` · หน้าเว็บพาไปตามนั้น
3. ยังไม่ล็อกอินเปิด `/results` → `/login` · `GET /api/items` → **401**
4. `staff1` เปิด `/telemetry` และ `/report` → หน้า "403 · ไม่มีสิทธิ์" (URL ไม่เปลี่ยน) · `GET /api/report` 403 · `GET /api/telemetry` 403 · `admin1` `GET /api/items` 403 · `POST /api/batches` 403 · `reviewer1` `POST /api/batches` 403
5. `staff2` ได้ 0 รายการ (ทั้งที่ `U1` มี 7) · `GET /api/items/<U1-id>` 403 · stream 403
6. ทุกหน้าที่เปิดมี `build-stamp` = `hw-34b-cy2t4i · mock · 0315db9 · 2026-12-18T08:36:20Z`
7. `data-testid` เพิ่มเติมที่พบ (ไม่อยู่ใน DESIGN): `logout` · `current-user` · `nav-submit` · `nav-results` · `nav-report`

**ข้อสังเกต / คำถาม**
- ผลตรงที่คาดทุกข้อ ไม่พบความผิดปกติ
- หน้า 403 แสดงที่ URL เดิม (ไม่ redirect) ตรงกับ G12 ที่ให้ "ถูกพากลับ `/login` หรือได้ 403" · สคริปต์ควรยอมรับทั้งสองแบบสำหรับผู้ที่ล็อกอินแล้ว

---

## CH-2 · กติกาสถานะ R1–R4 และ G7

**ผลที่คาด (เขียนก่อนสำรวจ)** ตามตารางค่าขอบของโจทย์ข้อ 5 หัวข้อ 5 และ TEST-DATA ส่วน 1

| บรรทัด | คาด |
|---|---|
| `[[REFUND:74:120]]` · `75` · `76` `refund please` | `WARN` · `ALERT` · `ALERT` |
| `[[CANCEL:75:120]] cancel fee?` · `[[PAYMENT:75:120]] card declined` | `ALERT` · `ALERT` |
| `[[ORDER:59:120]]` · `60` · `61` `where is it` | `WARN` · `OK` · `OK` |
| `[[ORDER:90:19]]` · `20` · `21` `where is it` | `WARN` · `OK` · `OK` |
| `help` · `helps` · `help!!` | `INVALID` · `OK` · `OK` |
| `[[BILLING:90:120]] refund please` | `INVALID` |
| `[[PAYMENT:90:10]] card declined` · `[[REFUND:90:120]] hi` · `[[ORDER:59:10]] where is it` · `[[BILLING:10:5]] where is it` | `ALERT` · `INVALID` · `WARN` · `INVALID` |
| `   help   ` · `[[REFUND:90:120]]  helps ` | `INVALID` · `ALERT` |

`data-original-status` = `data-status` (ยังไม่มีการแก้) · `data-attempts` = 1

**คำสั่งที่รัน**

```bash
curl -s -X POST -H "$K" $B/api/test/reset
T=$'[[REFUND:74:120]] refund please\n[[REFUND:75:120]] refund please\n[[REFUND:76:120]] refund please\n[[CANCEL:75:120]] cancel fee?\n[[PAYMENT:75:120]] card declined\n[[ORDER:59:120]] where is it\n[[ORDER:60:120]] where is it\n[[ORDER:61:120]] where is it\n[[ORDER:90:19]] where is it\n[[ORDER:90:20]] where is it\n[[ORDER:90:21]] where is it\nhelp\nhelps\nhelp!!\n[[BILLING:90:120]] refund please\n[[PAYMENT:90:10]] card declined\n[[REFUND:90:120]] hi\n[[ORDER:59:10]] where is it\n[[BILLING:10:5]] where is it\n   help   \n[[REFUND:90:120]]  helps '
playwright-cli fill '[data-testid=submit-text]' "$T"
playwright-cli click '[data-testid=submit-send]'
playwright-cli eval "() => [location.href, document.querySelector('[data-testid=submit-error]')?.textContent]"
playwright-cli goto http://127.0.0.1:3430/results
playwright-cli eval "() => [...document.querySelectorAll('[data-testid=result-row]')].map(r => [r.dataset.item, r.dataset.status, r.dataset.originalStatus, r.dataset.seq, r.dataset.attempts, r.dataset.upstream, r.innerText.replace(/\s+/g,' ').slice(0,80)].join(' | ')).join('\n')"
playwright-cli resize 1280 800
playwright-cli screenshot --filename=../evidence/exploration/ch2-results-r1-r4.png
playwright-cli eval "() => [...document.querySelectorAll('select,button,input,[role=tab],[data-testid]')].map(e => e.tagName+':'+(e.dataset.testid||'')).filter((v,i,a)=>a.indexOf(v)===i).join('\n')"
```

**ผลที่พบ** (ชุดเดียว 21 รายการ · จบภายใน ~8 วินาที · ภาพ `ch2-results-r1-r4.png`)

| `data-item` | บรรทัด | `data-status` / `data-original-status` | ตรงที่คาด |
|---|---|---|---|
| 1–3 | REFUND 74 / 75 / 76 | `WARN` / `ALERT` / `ALERT` | ✓ |
| 4–5 | CANCEL 75 · PAYMENT 75 | `ALERT` · `ALERT` | ✓ |
| 6–8 | ORDER 59 / 60 / 61 | `WARN` / `OK` / `OK` | ✓ |
| 9–11 | reply 19 / 20 / 21 | `WARN` / `OK` / `OK` | ✓ |
| 12–14 | `help` / `helps` / `help!!` | `INVALID` / `OK` / `OK` | ✓ |
| 15 | BILLING | `INVALID` | ✓ |
| 16–19 | PRI-1..4 | `ALERT` · `INVALID` · `WARN` · `INVALID` | ✓ |
| 20–21 | `   help   ` · `[[REFUND:90:120]]  helps ` | `INVALID` · `ALERT` | ✓ |

- ทุกแถว `data-attempts=1` · `data-seq` 1–21 ตามลำดับบรรทัด · `data-upstream` สลับ `172.20.0.4:8001` และ `172.20.0.2:8002`
- หน้า `/results` มีคอลัมน์ ชุด · บรรทัด · หน่วยงาน · ด่วน · ข้อความ · สถานะ · ป้ายระบบ · seq · ส่ง · upstream · request id · ลิงก์ `result-link` "รายละเอียด"
- หลังกดส่งสำเร็จ หน้าเว็บยังอยู่ที่ `/submit` และ `submit-error` ไม่มีข้อความ

**ข้อสังเกต / คำถาม**
- **OBS-1 (น่าจะเป็นข้อบกพร่อง · FR-24):** หน้า `/results` ไม่มีตัวกรองสถานะ (`ALERT` · `WARN` · ทั้งหมด) · ค้นทุก `select` · `button` · `input` · `[role=tab]` · `[data-testid*=filter]` ได้ 0 ตัว · FR-24 เป็นลำดับ Could แต่อยู่ใน REQUIREMENTS จึงบันทึกไว้
- **OBS-2 (ข้อสังเกตต่อสคริปต์):** `data-upstream` เป็น IP ภายใน network ของ compose (`172.20.0.x:8001`) ไม่ใช่ชื่อ service และ IP เปลี่ยนได้ระหว่างรอบ (`app/logs/nginx_access.log` มี `172.20.0.3:8002` จากรอบก่อน และ `hw/app/TEST.md` บันทึก `172.19.0.x`) → สคริปต์ต้องเทียบด้วยพอร์ตท้าย `:8001` / `:8002` เท่านั้น
- คำถาม: หลังส่งสำเร็จไม่เห็นข้อความยืนยันชัดเจนบนหน้า `/submit` · ผู้ใช้อาจไม่รู้ว่ารับแล้ว (ด้าน UX ไม่อยู่ใน FR)

---

## CH-3 · การสตรีมคำตอบร่าง (SSE)

**ผลที่คาด (เขียนก่อนสำรวจ)**
1. ก่อนเปิด Dispatcher `reply-draft` ว่าง และไม่มี `data-ttft-ms`
2. หลังเปิด Dispatcher ข้อความใน `reply-draft` ยาวขึ้น 12 ครั้ง ครั้งละ 10 ตัว `x` (รวม 120) ในขณะสถานะยังเป็น `PROCESSING`
3. `data-ttft-ms` เป็นจำนวนเต็ม > 0 ประมาณ 200 (`MOCK_DELAY_MS`)
4. สถานะสุดท้าย `OK` · หน้าแสดง `ORDER · cancel_order` · `90%` · `120 ตัวอักษร`

**คำสั่งที่รัน**

```bash
curl -s -X POST -H "$K" $B/api/test/reset
curl -s -X POST -H "$K" -H 'Content-Type: application/json' -d '{"paused":true}' $B/api/test/dispatcher
playwright-cli goto $B/submit
playwright-cli fill '[data-testid=submit-text]' '[[ORDER:90:120]] where is it'
playwright-cli click '[data-testid=submit-send]'
playwright-cli goto $B/results
playwright-cli eval "() => document.querySelector('[data-testid=result-link]').getAttribute('href')"
playwright-cli goto $B/items/<id>
playwright-cli eval "() => { window.__lens=[]; const el=document.querySelector('[data-testid=reply-draft]'); new MutationObserver(()=>window.__lens.push([el.textContent.length, el.dataset.ttftMs||'', document.body.innerText.match(/(QUEUED|PROCESSING|OK|WARN|ALERT|INVALID|ERROR)/)?.[0]])).observe(el,{childList:true,subtree:true,characterData:true,attributes:true}); return [el.textContent.length, el.dataset.ttftMs] }"
curl -s -X POST -H "$K" -H 'Content-Type: application/json' -d '{"paused":false}' $B/api/test/dispatcher
playwright-cli screenshot --filename=../evidence/exploration/ch3-sse-streaming.png
playwright-cli eval "() => JSON.stringify(window.__lens)"
playwright-cli eval "() => { const el=document.querySelector('[data-testid=reply-draft]'); return [el.textContent.length, el.dataset.ttftMs, document.querySelector('main').innerText.slice(0,600)] }"
```

**ผลที่พบ**
1. ก่อนเปิด: ความยาว 0 · `data-ttft-ms` = `null` ✓
2. ตัวสังเกตบันทึก `[0,"204","PROCESSING"]` แล้ว `10, 20, 30, … 120` ทั้งหมดในสถานะ `PROCESSING` → ยาวขึ้น **12 ครั้ง** ก่อนสถานะสุดท้าย ✓ (ภาพ `ch3-sse-streaming.png` จับระหว่างสตรีม)
3. `data-ttft-ms="204"` ✓ (ตั้งพร้อม chunk แรก)
4. สถานะสุดท้าย `OK` · หน้าแสดง `ORDER · cancel_order` · `90% · 120 ตัวอักษร` · `TTFT 204 ms` · ตารางการส่ง (ครั้งที่ · ส่ง · chunk แรก · จบ · HTTP · X-Upstream · X-Request-Id · ข้อผิดพลาด) ✓
5. `data-testid` บนหน้ารายละเอียด: `item-detail` · `item-status` · `item-urgent` · `item-text` · `reply-draft` · `override-open` · `override-history` · `override-history-row` / `override-history-empty` · `attempt-log` · `attempt-row` · `resubmit` (เฉพาะ `ERROR`)

**ข้อสังเกต / คำถาม**
- ตรงที่คาดทุกข้อ · TC-SSE-1 ควรหยุด Dispatcher ก่อนส่งแล้วเปิดหน้ารายละเอียดก่อนเปิด Dispatcher เพื่อให้จับการเพิ่มทุกครั้งได้แน่นอน (ไม่ขึ้นกับจังหวะ)
- ช่วงเวลาสตรีมรวม ~1.4 วินาที → GIF ของ TC-SSE-1 สั้นพอแน่นอน

---

## CH-4 · การตรวจชุด G1 · G2 · G3 และเพดาน G6

**ผลที่คาด (เขียนก่อนสำรวจ)**

| กรณี | คาด |
|---|---|
| G1 0 / 1 / 29 / 30 / 31 บรรทัด | 400 / 201 / 201 / 201 / 400 |
| G3 ด่วน 4 / 5 / 6 · ปกติ 6 | 201 / 201 / 400 / 201 |
| G2 ข้อความ 499 / 500 / 501 (+ ส่วนนำ) | 201 / 201 / 400 |
| G2 ไม่มีส่วนนำ 500 / 501 · ไทย 500/501 code point · emoji 500/501 code point | 201/400 · 201/400 · 201/400 |
| G2 บรรทัดว่างแทรก · บรรทัดมีแต่ช่องว่าง · มีแต่ส่วนนำ | 400 · 400 · 400 |
| G2 ขึ้นบรรทัดใหม่ท้ายสุด | 201 (ตัดบรรทัดว่างท้ายสุด) |
| ชุดที่ถูกปฏิเสธ | ไม่บันทึกรายการใด |
| G6 (หยุด Dispatcher) P 180 → n 19 (199) → n 1 (200) → n 1 (201) | 201 · 201 · 429 `Retry-After: 60` |
| G6 ที่ P 200: n 8 (208) · n 9 (209) · n 30 (230) · ด่วน 5 | 429/60 · 429/120 · 429/240 · 201 |
| `telemetry-pending` หลังด่วน 5 | ยังเป็น 200 (ด่วนไม่นับ) |
| หน้า `/submit` เมื่อ 429 · ด่วน 6 · ช่องว่าง | `submit-error` มีเหตุผล |

**คำสั่งที่รัน**

```bash
curl -s -X POST -H "$K" $B/api/test/reset
curl -s -X POST -H "$K" -H 'Content-Type: application/json' -d '{"paused":true}' $B/api/test/dispatcher
for n in 0 1 29 30 31; do echo -n "G1 n=$n: "; mk $n 0 | post; done
for n in 4 5 6; do echo -n "G3 urgent n=$n: "; mk $n 1 | post; done
echo -n "G3 6 normal: "; mk 6 0 | post
for L in 499 500 501; do python -c "import json; print(json.dumps({'lines':['[[ORDER:90:120]] '+'a'*$L,'[[ORDER:90:120]] where is it'],'urgent':False}))" | post; done
python -c "import json; print(json.dumps({'lines':['a'*500]}))" | post            # และ 'a'*501
python -c "import json; print(json.dumps({'lines':['\u0e01\u0e48'*250]}))" | post  # และ +'x'
python -c "import json; print(json.dumps({'lines':['\U0001F44D\U0001F3FD'*250]}))" | post   # และ +'a'
python -c "import json; print(json.dumps({'text':'where is it\n\nhelps'}))" | post
python -c "import json; print(json.dumps({'text':'where is it\n     \nhelps'}))" | post
python -c "import json; print(json.dumps({'text':'where is it\nhelps\n'}))" | post
python -c "import json; print(json.dumps({'lines':['[[ORDER:90:120]] ']}))" | post
curl -s -b s1.txt $B/api/items | python -c "import json,sys; d=json.load(sys.stdin); d=d.get('items',d) if isinstance(d,dict) else d; print('items stored:',len(d))"
# G6
curl -s -X POST -H "$K" $B/api/test/reset; curl -s -X POST -H "$K" -H 'Content-Type: application/json' -d '{"paused":true}' $B/api/test/dispatcher
for i in 1 2 3 4 5 6; do mk 30 0 | post >/dev/null; done; curl -s -b a.txt $B/api/telemetry
mk 19 0 | post; mk 1 0 | post; mk 1 0 | post; mk 9 0 | post; mk 8 0 | post; mk 30 0 | post; mk 5 1 | post
curl -s -b a.txt $B/api/telemetry
playwright-cli goto $B/submit
playwright-cli fill '[data-testid=submit-text]' '[[ORDER:90:120]] queued 201'
playwright-cli click '[data-testid=submit-send]'
playwright-cli eval "() => document.querySelector('[data-testid=submit-error]')?.textContent"
playwright-cli screenshot --filename=../evidence/exploration/ch4-g6-queue-full.png
playwright-cli fill '[data-testid=submit-text]' $'u1\nu2\nu3\nu4\nu5\nu6 urgent'
playwright-cli check '[data-testid=submit-urgent]'
playwright-cli click '[data-testid=submit-send]'
playwright-cli eval "() => document.querySelector('[data-testid=submit-error]')?.textContent"
playwright-cli fill '[data-testid=submit-text]' ''
playwright-cli uncheck '[data-testid=submit-urgent]'
playwright-cli click '[data-testid=submit-send]'
playwright-cli eval "() => [document.querySelector('[data-testid=submit-error]')?.textContent, document.querySelector('[data-testid=submit-send]').disabled, location.href]"
```

**ผลที่พบ**

| กรณี | HTTP · เหตุผล | ตรง |
|---|---|---|
| G1 0 | 400 "ต้องมีอย่างน้อย 1 รายการ" (`rule: G1`) | ✓ |
| G1 1 / 29 / 30 | 201 `items` 1 / 29 / 30 | ✓ |
| G1 31 | 400 "ส่งได้ชุดละไม่เกิน 30 รายการ (ส่งมา 31 รายการ)" | ✓ |
| G3 ด่วน 4 / 5 | 201 `urgent: true` | ✓ |
| G3 ด่วน 6 | 400 "ชุดด่วนมีได้ไม่เกิน 5 รายการ (ส่งมา 6 รายการ)" | ✓ |
| G3 ปกติ 6 | 201 | ✓ |
| G2 499 / 500 (+ ส่วนนำ) | 201 / 201 | ✓ |
| G2 501 (+ ส่วนนำ) · ไม่มีส่วนนำ 501 · ไทย 501 · emoji 501 | 400 "บรรทัดที่ 1 ยาว 501 ตัวอักษร เกิน 500 ตัวอักษร" | ✓ |
| G2 ไม่มีส่วนนำ 500 · ไทย 500 · emoji 500 | 201 (นับ code point ถูก) | ✓ |
| บรรทัดว่างแทรก · มีแต่ช่องว่าง | 400 "บรรทัดที่ 2 ว่าง ต้องมีข้อความ 1–500 ตัวอักษร" | ✓ |
| มีแต่ส่วนนำ | 400 "บรรทัดที่ 1 ว่าง …" | ✓ |
| ขึ้นบรรทัดใหม่ท้ายสุด | 201 `items: 2` | ✓ |
| จำนวนที่บันทึก | 84 = ผลรวมของชุดที่ได้ 201 เท่านั้น (ชุดที่ถูกปฏิเสธไม่บันทึก) | ✓ |
| G6 P = 180 | `{"pending":180}` | ✓ |
| 199 · 200 | 201 · 201 | ✓ |
| 201 | 429 · `retry-after: 60` · "คิวเต็ม ลองใหม่อีก 1 นาที" | ✓ |
| 209 · 208 · 230 | 429/120 · 429/60 · 429/240 | ✓ |
| ด่วน 5 ที่ P 200 | 201 · `pending` ยังเป็น 200 | ✓ |
| หน้าเว็บ 429 | `submit-error` = "คิวเต็ม ลองใหม่อีก 1 นาที · ลองใหม่ใน 60 วินาที" (ภาพ `ch4-g6-queue-full.png`) | ✓ |
| หน้าเว็บด่วน 6 · ช่องว่าง | `submit-error` แสดงเหตุผล G3 · G1 · ปุ่มไม่ถูกปิด · ยังอยู่ `/submit` | ✓ |

**ข้อสังเกต / คำถาม**
- ตรงที่คาดทุกข้อ ไม่พบความผิดปกติ
- body ของ 400 มี `rule` (`G1` · `G2` · `G3`) และ 429 มี `code: queue_full` · `retry_after` → สคริปต์ตรวจได้ทั้ง header และ body
- ยังไม่ได้ทดสอบว่า P นับรายการ `PROCESSING` ด้วย (ต้องจังหวะพอดีตอน Dispatcher กำลังส่ง) → บันทึกเป็นความเสี่ยงใน TEST-PLAN

---

## CH-5 · ลำดับการหยิบ G4 และการลองซ้ำ G5

**ผลที่คาด (เขียนก่อนสำรวจ)** (หยุด Dispatcher → ส่งตามลำดับ → เปิด · เรียงตาม `data-seq`)

| สถานการณ์ | คาด |
|---|---|
| ปกติ 10 → ด่วน A 5 → ด่วน B 5 | A1–A4 · N01 · A5 B1–B3 · N02 · B4 B5 · N03–N10 |
| ด่วน A 5 → ด่วน B 5 (ไม่มีปกติ) | A1–A5 · B1–B5 |
| ปกติ 2 → ด่วน 3 | A1–A3 · N01 · N02 |
| ปกติ 3 → ด่วน 4 | A1–A4 · N01–N03 |
| `fail2` · `poison` · ปกติ ในชุดเดียว | `OK` attempts 3 · `ERROR` attempts 3 · `OK` attempts 1 |
| กด "ส่งใหม่" ที่รายการ `ERROR` (`staff1`) | ชุดใหม่ 1 รายการ · `staff2` ส่งใหม่ไม่ได้ (403) |

**คำสั่งที่รัน**

```bash
run() { curl -s -X POST -H "$K" $B/api/test/reset >/dev/null
        curl -s -X POST -H "$K" -H 'Content-Type: application/json' -d '{"paused":true}' $B/api/test/dispatcher >/dev/null
        for spec in "$@"; do python -c "import json,sys; p,n,u=sys.argv[1].split(':'); print(json.dumps({'lines':['[[ORDER:90:120]] %s%02d'%(p,i) for i in range(1,int(n)+1)],'urgent':u=='1'}))" "$spec" | post; done
        curl -s -X POST -H "$K" -H 'Content-Type: application/json' -d '{"paused":false}' $B/api/test/dispatcher >/dev/null; sleep 10
        curl -s -b s1.txt $B/api/items > items.json
        python -c "import json; d=json.load(open('items.json')); d=d.get('items',d) if isinstance(d,dict) else d; d=sorted(d,key=lambda x:int(x.get('seq') or 0)); print(' '.join('%s:%s'%(x['seq'],x['text'][-7:]) for x in d)); print({x.get('status') for x in d}, max(x['attempts'] for x in d))"; }
run normal:10:0 urgA:5:1 urgB:5:1
run urgA:5:1 urgB:5:1
run normal:2:0 urgA:3:1
run normal:3:0 urgA:4:1
curl -s -X POST -H "$K" $B/api/test/reset
curl -s -b s1.txt -H 'Content-Type: application/json' -d '{"lines":["[[ORDER:90:120]] fail2 where is my order","[[ORDER:90:120]] poison where is my order","[[ORDER:90:120]] where is it"],"urgent":false}' $B/api/batches
curl -s -b s1.txt $B/api/items          # อ่าน status · original_status · attempts · upstream · error
curl -s -b s1.txt $B/api/items/<poison-id>
curl -s -b s1.txt -X POST $B/api/items/<poison-id>/resubmit
curl -s -w ' %{http_code}' -b s2.txt -X POST $B/api/items/<poison-id>/resubmit
curl -s -b a.txt $B/api/telemetry
```

**ผลที่พบ**

| สถานการณ์ | ลำดับ `data-seq` ที่ได้ | ตรง |
|---|---|---|
| ปกติ 10 → A5 → B5 | 1–4 A01–A04 · 5 N01 · 6 A05 · 7–9 B01–B03 · 10 N02 · 11–12 B04 B05 · 13–20 N03–N10 | ✓ |
| A5 → B5 | 1–10 A01–A05 B01–B05 | ✓ |
| ปกติ 2 → ด่วน 3 | 1–3 A01–A03 · 4–5 N01 N02 | ✓ |
| ปกติ 3 → ด่วน 4 | 1–4 A01–A04 · 5–7 N01–N03 | ✓ |

- `fail2` → `OK` · `attempts 3` · `poison` → `ERROR` · `original_status ERROR` · `attempts 3` · `error http_500` · `answer null` · `attempt_log` มี 3 แถว (HTTP 500 ทุกแถว) ไม่มีครั้งที่ 4 · ปกติ → `OK` · `attempts 1` ✓
- `staff1` ส่งใหม่ → 201 `{"batch_id":2,"items":1}` ✓ · `staff2` → 403 "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้" ✓
- หน้ารายละเอียดของรายการ `ERROR` (ผู้ส่งงาน) มีปุ่ม `data-testid="resubmit"` "ส่งใหม่" ✓

**ข้อสังเกต / คำถาม**
- **OBS-3 (ข้อสังเกตด้านการใช้งาน):** หลังรายการ `poison` ได้ HTTP 500 จาก `mock-ai-0` หน้า `/telemetry` แสดง upstream `:8001` เป็น `down` (`last_result = fail`) ทั้งที่ container ยังทำงานและตอบรายการอื่นได้ปกติ · ตรงตาม DESIGN 7.5 (fail ครั้งล่าสุด → down) แต่ผู้ดูแลระบบอาจเข้าใจผิดว่าเครื่องดับ · สคริปต์ของ TC ที่ตรวจ `data-state` ต้องไม่มีข้อความ `poison` ในรอบเดียวกัน
- การส่งใหม่ของ `poison` ทำให้ `telemetry-pending` เป็น 1 ช่วงสั้น ๆ ระหว่างลองซ้ำ (ใช้เวลา ~1.5 วินาทีต่อรายการเพราะหน่วง 500 ms × attempt)

---

## CH-6 · การแก้ผล G8 และรายงาน G9 · G10 · G11

**ผลที่คาด (เขียนก่อนสำรวจ)**
1. ชุด OK 3 · WARN 2 · INVALID 2 ของ `U1` → `report-row` U1 `data-ok-rate="60.0"` · `data-alert="none"` · `data-total="7"` · `data-n-invalid="2"` · U2 `NA` / `none` / 0
2. CSV: หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · `2026-12-18,U1,7,3,2,0,2,0,60.0` · `2026-12-18,U2,0,0,0,0,0,0,NA`
3. เหตุผล `too short` (9) และ `   too short   ` (9 หลังตัด) → 400 · `wrong cat!` (10) → 200 · ข้อความไทย 11 ตัว → 200
4. `staff1` · `admin1` แก้ → 403 · สถานะใหม่ `ERROR` → 400 · รายการ `QUEUED` และ `ERROR` → 409
5. หลังแก้ WARN→OK: `data-status=OK` · `data-original-status=WARN` · ประวัติมี จาก/เป็น/ผู้แก้/เวลา/เหตุผล
6. แก้ OK→WARN 1 รายการ (OK 2 · WARN 3) → `40.0` · `red`
7. กล่องโต้ตอบบนหน้าเว็บ: `override-status` มี 4 ค่า · เหตุผล 9 ตัว → `override-error`

**คำสั่งที่รัน**

```bash
curl -s -X POST -H "$K" $B/api/test/reset
curl -s -b s1.txt -H 'Content-Type: application/json' -d '{"lines":["[[ORDER:90:120]] ok 01","[[ORDER:90:120]] ok 02","[[ORDER:90:120]] ok 03","[[ORDER:59:120]] warn 01","[[ORDER:59:120]] warn 02","help","help"],"urgent":false}' $B/api/batches
curl -s -b r.txt "$B/api/report"; curl -s -b r.txt "$B/api/report.csv?date=2026-12-18" -D -
ov() { curl -s -w ' %{http_code}' -b $2 -H 'Content-Type: application/json' -d "$3" $B/api/items/$4/override; }
ov reason9     r.txt  '{"status":"OK","reason":"too short"}'        <warn-id>
ov reason9pad  r.txt  '{"status":"OK","reason":"   too short   "}'  <warn-id>
ov staff1      s1.txt '{"status":"OK","reason":"wrong cat!!"}'      <warn-id>
ov admin1      a.txt  '{"status":"OK","reason":"wrong cat!!"}'      <warn-id>
ov badstatus   r.txt  '{"status":"ERROR","reason":"wrong cat!!"}'   <warn-id>
ov reason10    r.txt  '{"status":"OK","reason":"wrong cat!"}'       <warn-id>
ov reason11th  r.txt  '{"status":"WARN","reason":"หมวดผิดครับ"}'      <ok-id>
ov second      r.txt  '{"status":"WARN","reason":"wrong cat!!"}'    <ok-id-2>
curl -s -b r.txt "$B/api/report?date=2026-12-18"; curl -s -b r.txt "$B/api/report?date=2026-12-17"; curl -s -o /dev/null -w '%{http_code}\n' -b r.txt "$B/api/report?date=2026-13-45"
# 409: รายการ QUEUED (หยุด Dispatcher) และรายการ ERROR (poison)
playwright-cli goto $B/report
playwright-cli eval "() => [document.querySelector('[data-testid=report-date]').value, ...[...document.querySelectorAll('[data-testid=report-row]')].map(r=>JSON.stringify(r.dataset)), document.querySelector('[data-testid=report-export-csv]')?.outerHTML.slice(0,200)]"
playwright-cli screenshot --filename=../evidence/exploration/ch5-report-red.png
playwright-cli goto $B/results
playwright-cli click '[data-testid=result-row][data-status=WARN][data-original-status=WARN] [data-testid=override-open]'
playwright-cli eval "() => [...document.querySelectorAll('[data-testid=override-status] option')].map(o=>o.value).join(',')"
playwright-cli select '[data-testid=override-status]' OK
playwright-cli fill '[data-testid=override-reason]' 'too short'
playwright-cli click '[data-testid=override-submit]'
playwright-cli eval "() => document.querySelector('[data-testid=override-error]')?.textContent"
playwright-cli screenshot --filename=../evidence/exploration/ch5-override-error.png
playwright-cli fill '[data-testid=override-reason]' 'wrong cat!'
playwright-cli click '[data-testid=override-submit]'
playwright-cli eval "() => [!!document.querySelector('[data-testid=override-reason]'), [...document.querySelectorAll('[data-testid=result-row]')].map(r=>r.dataset.status+'/'+r.dataset.originalStatus).join(' ')]"
playwright-cli goto $B/items/<overridden-id>
```

**ผลที่พบ**
1. รายงาน U1 `ok_rate 60.0` · `alert_color none` · `total 7` · `invalid 2` · U2 `NA` · 0 ✓
2. CSV `content-type: text/csv; charset=utf-8` · `content-disposition: attachment; filename="report-2026-12-18.csv"` · เนื้อหาตรงที่คาดทุกตัว ✓
3. 9 ตัว และ 9 ตัวหลังตัด → 400 "เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร" (`rule: G8`) ✓ · 10 ตัว → 200 พร้อม `override.from_status WARN → to_status OK · reviewer reviewer1` ✓ · ข้อความไทย → 200 (ดูหมายเหตุ)
4. `staff1` 403 · `admin1` 403 · `ERROR` เป็นสถานะใหม่ → 400 "สถานะใหม่ต้องเป็น OK · WARN · ALERT · INVALID" · `QUEUED` → 409 · `ERROR` → 409 (`code: not_overridable`) ✓
5. หน้ารายละเอียด: สถานะ `OK` · "ป้ายที่ระบบคิด WARN" · ประวัติ `2026-12-18 08:41:25.578Z · WARN → OK · reviewer1 · wrong cat!` ✓
6. หลังแก้ OK→WARN เพิ่ม 1 รายการ: U1 `ok 2 · warn 3 · ok_rate 40.0 · alert_color red` ✓ · วันก่อนหน้า (`2026-12-17`) ได้ทั้ง 2 หน่วยงานเป็น 0 / `NA` · วันที่ผิดรูป → 400
7. `report-date` ค่าเริ่มต้น `2026-12-18` (วันนี้ตามเวลาไทย) · `report-row` มี `data-unit` · `data-ok-rate` · `data-alert` · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` · `data-date` ✓ · `report-export-csv` เป็นลิงก์ `href="/api/report.csv?date=2026-12-18"` มี `download` ✓ (ภาพ `ch5-report-red.png` U1 `50.0` แดงหลังมีรายการเพิ่ม)
8. กล่องโต้ตอบ: ตัวเลือก `OK,WARN,ALERT,INVALID` · 9 ตัว → `override-error` "เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร" (ภาพ `ch5-override-error.png`) · 10 ตัว → กล่องปิด แถวเป็น `OK/WARN` ✓

**ข้อสังเกต / คำถาม**
- **OBS-4 (ข้อบกพร่องเล็ก · UX):** ปุ่ม `override-open` แสดงบนแถวที่ `data-status="ERROR"` ด้วย แม้ API จะตอบ 409 เมื่อพยายามแก้ · ผู้ตรวจทานกดได้แต่แก้ไม่ได้ · G8 ระบุว่าแก้ได้เฉพาะ `OK` · `WARN` · `ALERT` · `INVALID`
- หมายเหตุเครื่องมือ: ข้อความไทยที่ส่งผ่านอาร์กิวเมนต์ `curl` ใน Git Bash บน Windows ถูกแปลงเป็น `???????????` ก่อนถึงเว็บ (ไม่ใช่ความผิดของเว็บ) → TC-G8-3 ต้องส่งข้อความไทยจาก Playwright (Node · UTF-8) เท่านั้น และตรวจว่าประวัติแสดง `หมวดผิดครับ` ตรงตัว
- ภาพ `ch5-report-red.png` ถ่ายหลังเพิ่มรายการ `QUEUED` (จบเป็น `OK`) และ `poison` (`ERROR`) จึงเป็น `total 9` · `ok 3 · warn 3 · error 1` → `50.0` แดง · ยืนยันว่า `ERROR` ไม่ถูกนับในตัวหาร

---

## CH-7 · Telemetry · กระจายโหลด · Failover · ความปลอดภัย

**ผลที่คาด (เขียนก่อนสำรวจ)**
1. `admin1` ล็อกอินแล้วไปหน้า `/telemetry` · ส่ง 30 รายการ → ครบสถานะสุดท้ายภายใน 60 วินาที (คาด ~6 วินาที)
2. `upstream-row` 2 แถว (`:8001` · `:8002`) `data-state="up"` · `data-count` > 0 ทั้งคู่ · `telemetry-pending` = 0 หลังจบ · ไม่มีข้อความลูกค้าในหน้า
3. `nginx_access.log` มี upstream 2 ที่อยู่
4. `docker compose -p supporttriage34 stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 รายการ → ไม่มี `ERROR` · แถว `:8002` เป็น `down`
5. เรียก `nginx:8080` โดยไม่มี `Authorization` หรือ key ผิด → 401 · key `mock-only-not-a-secret` ไม่อยู่ใน `.next/static`

**คำสั่งที่รัน**

```bash
curl -s -X POST -H "$K" $B/api/test/reset
playwright-cli click '[data-testid=logout]'
playwright-cli goto $B/login
playwright-cli fill '[data-testid=login-username]' admin1
playwright-cli fill '[data-testid=login-password]' Hw-test-pass
playwright-cli click '[data-testid=login-submit]'
python -c "import json; print(json.dumps({'lines':['[[ORDER:90:120]] lb %02d'%i for i in range(1,31)]}))" | curl -s -b s1.txt -H 'Content-Type: application/json' -d @- $B/api/batches
# วนอ่าน /api/items ทุก 1 วินาทีจนครบ 30 สถานะสุดท้าย
playwright-cli goto $B/telemetry
playwright-cli eval "() => [document.querySelector('[data-testid=telemetry-pending]').textContent, ...[...document.querySelectorAll('[data-testid=upstream-row]')].map(r=>JSON.stringify(r.dataset)), document.body.innerText.includes('lb 0')]"
playwright-cli screenshot --filename=../evidence/exploration/ch6-telemetry-lb.png
cut -d'|' -f3 hw/app/logs/nginx_access.log | sort | uniq -c
curl -s -X POST -H "$K" $B/api/test/reset
docker compose -p supporttriage34 stop mock-ai-1; sleep 10
python -c "import json; print(json.dumps({'lines':['[[ORDER:90:120]] failover %02d'%i for i in range(1,21)]}))" | curl -s -b s1.txt -H 'Content-Type: application/json' -d @- $B/api/batches
sleep 12; curl -s -b s1.txt $B/api/items       # นับ status · attempts · upstream
curl -s -b a.txt $B/api/telemetry
playwright-cli goto $B/telemetry
playwright-cli screenshot --filename=../evidence/exploration/ch6-telemetry-failover.png
docker compose -p supporttriage34 start mock-ai-1
docker exec supporttriage34-web-1 sh -c 'wget -q -S -O- --post-data="{}" --header="Content-Type: application/json" http://nginx:8080/v1/chat/completions'
docker exec supporttriage34-web-1 sh -c 'node -e "fetch(\"http://nginx:8080/v1/chat/completions\",{method:\"POST\",headers:{\"Authorization\":\"Bearer wrong\"},body:\"{}\"}).then(r=>console.log(\"wrong key\",r.status))"'
docker exec supporttriage34-web-1 sh -c 'grep -rl "mock-only-not-a-secret" /app/.next/static | wc -l'
curl -s -w ' %{http_code}\n' $B/api/health
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'X-Test-Key: wrong' $B/api/test/reset
```

**ผลที่พบ**
1. `admin1` ไปหน้า `/telemetry` · 30 รายการครบสถานะสุดท้ายใน **6 วินาที** ✓
2. `telemetry-pending` = `0` · `upstream-row` `172.20.0.2:8002 up count 15` · `172.20.0.4:8001 up count 15` · ไม่มีข้อความลูกค้าในหน้า ✓ (ภาพ `ch6-telemetry-lb.png`)
3. `nginx_access.log` มีทั้ง `:8001` และ `:8002` · log_format `request_id|msec|upstream_addr|…|hw-34b-cy2t4i` ✓ · บางบรรทัดเป็น `172.20.0.2:8002, 172.20.0.4:8001` (NGINX ลองซ้ำไปอีกตัว)
4. Failover: 20/20 `OK` · ทุกรายการ `attempts 1` · upstream `172.20.0.4:8001` 16 รายการ และ `172.20.0.2:8002, 172.20.0.4:8001` 4 รายการ · telemetry `:8002 count 0 · last_result fail · state down` · `:8001 count 20 · up` ✓ (ภาพ `ch6-telemetry-failover.png`) · เปิด `mock-ai-1` คืนแล้ว
5. ไม่มี key → 401 · key ผิด → 401 · พบ key ใน `.next/static` 0 ไฟล์ · health 200 `{"status":"ok"}` · test API key ผิด → 403 ✓

**ข้อสังเกต / คำถาม**
- ตรงที่คาดทุกข้อ
- `data-upstream` ของ `result-row` เป็นค่า `X-Upstream` ดิบ อาจมี 2 ที่อยู่คั่นด้วย `, ` เมื่อ NGINX ลองซ้ำ → สคริปต์ TC-SYS-2 ต้องตรวจที่อยู่ **สุดท้าย** ลงท้าย `:8001`
- ต้องคืน `mock-ai-1` ทุกครั้งหลัง TC-SYS-2 แม้ TC ล้มเหลว (ใส่ใน `afterEach`) ไม่งั้น TC ถัดไปที่ตรวจ 2 upstream จะพัง

---

## สรุปข้อสังเกต

| รหัส | เรื่อง | ระดับ | FR · BR | ส่งต่อ |
|---|---|---|---|---|
| OBS-1 | `/results` ไม่มีตัวกรองสถานะ (`ALERT` · `WARN` · ทั้งหมด) | ปานกลาง (FR ลำดับ Could ที่ไม่ได้ทำ) | FR-24 | TC-UI-1 (คาดว่าจะไม่ผ่าน · เว็บผิด) |
| OBS-2 | `data-upstream` เป็น IP ของ network compose ที่เปลี่ยนได้ระหว่างรอบ | ข้อสังเกตต่อสคริปต์ | FR-06 · FR-14 | ตรวจด้วยพอร์ตท้าย |
| OBS-3 | `poison` (HTTP 500 จาก upstream ที่ยังทำงาน) ทำให้ upstream นั้นขึ้น `down` | ต่ำ (ตรงตาม DESIGN 7.5 แต่ทำให้เข้าใจผิดได้) | FR-14 | ไม่ใส่ `poison` ใน TC ที่ตรวจ `data-state` |
| OBS-4 | `override-open` แสดงบนแถว `ERROR` แม้แก้ไม่ได้ (API 409) | ต่ำ (UX) | FR-11 · BR-G8 | TC-G8-4 ตรวจ API 409 และบันทึกพฤติกรรมของปุ่ม |

ไม่พบความผิดในกติกา R1–R4 · G1–G12 ที่ค่าขอบใดเลยในโหมด `BUG_MODE=0`
