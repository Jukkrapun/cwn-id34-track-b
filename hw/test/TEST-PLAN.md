# Test Plan · SupportTriage (แทร็ก B ข้อ 5 · `hw-34b-cy2t4i`)

ขั้น D2 · ผู้เขียน: Claude (sub-agent ของ Claude Code session หลัก) · ผู้ตรวจไขว้ (D3): บัญชี `cyolo1` · Codex CLI · run `d3-supporttriage-20261218` · ผลการแก้ตามข้อค้นพบอยู่ใน [PLAN-REVIEW.md](PLAN-REVIEW.md)
อ้างอิง: โจทย์กลาง (G1–G12 · V1–V17) · โจทย์ข้อ 5 หัวข้อ 5 (R1–R4) และ 9 (Test Case ขั้นต่ำ) · `hw/docs/REQUIREMENTS.md` · `hw/docs/DESIGN.md` · `hw/docs/TEST-DATA.md` · [CHARTERS.md](CHARTERS.md) · [EXPLORATION.md](EXPLORATION.md)

ฉบับแก้ไขหลัง D3: 58 → **61 Test Case** (เพิ่ม TC-G5-3 · TC-G10-2 · TC-SYS-4 · ขยายขั้นตอนใน TC เดิม)

## 1. ขอบเขตและแนวทาง

| เรื่อง | รายละเอียด |
|---|---|
| สิ่งที่ทดสอบ | เว็บ SupportTriage โหมดจำลองทั้งระบบ (`web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`) ผ่านเบราว์เซอร์และ API ของเว็บ · การสลับค่าโหมดผ่านตัวแปรแวดล้อม (FR-20) ด้วย upstream ทดสอบ `stub-ai` · หน้า Live Training Dashboard แบบออฟไลน์ |
| ไม่อยู่ในขอบเขต | คุณภาพโมเดล (NFR-04 · NFR-05) · SLO ของ Serving บน GPU (NFR-01–03 · NFR-08 · NFR-10 แบบ GPU) · การเทรน (NFR-11) · ตรวจในระยะ B และ C ด้วย `hw_checker` และ `loadgen` · การสลับไปเครื่อง GPU จริงมีหลักฐานในระยะ C (`gpu-e2e.gif` · `build-stamp` ที่มี `VAST_INSTANCE_ID`) · วันข้ามเที่ยงคืน (NFR-13) ต้องตั้ง `received_at` ซึ่งทำผ่านเว็บไม่ได้ → อยู่ใน unit test ฝั่งเว็บ (TEST-DATA TC-G9-6) |
| ระดับ | E2E ด้วย Playwright (TypeScript) กับ Chromium · ตรวจทั้งหน้าเว็บ (`data-testid` · `data-*`) และ HTTP (รหัส · header · body) · ทุกการส่งชุดที่ "รับ" ตรวจ response `POST /api/batches` = **201** และ `items` = จำนวนบรรทัด (ดัก `page.waitForResponse`) |
| เทคนิค | **Boundary Value Analysis 3 จุด** (ต่ำกว่าเส้น · เท่ากับเส้น · สูงกว่าเส้น) ทุกกติกาที่มีตัวเลข · Equivalence Partitioning (หมวดเรื่องเงิน 3 หมวด · หมวดอื่น · หมวดนอกรายการ) · Decision Table สำหรับ G7 · State Transition (`QUEUED` → `PROCESSING` → สถานะสุดท้าย → แก้ผล) · Role-based access matrix สำหรับ G12 · Fault injection ด้วย `stub-ai` (G5 · FR-20) |
| เหตุผลเรื่องค่าขอบ | บั๊กที่ฝังใน `BUG_MODE=1` เป็นบั๊กค่าขอบใน R1–R4 / G3–G6 ที่ผู้ทดสอบไม่รู้ตำแหน่ง → ทุกเส้นใน R1–R4 · G3–G6 มี TC ทั้งต่ำกว่า · เท่ากับ · สูงกว่า และบางเส้นทดสอบซ้ำในหลายหมวด (ตาราง 6) |
| ความเป็นอิสระ | `beforeEach`: **R** แล้วตรวจ `telemetry-pending` = 0 · `afterEach` ใช้ helper `quiesce()` = **R** (ลบทุกรายการและคืน `paused=false` ตาม DESIGN 9.3 จึงไม่มีงานค้างให้หยิบ) → poll `GET /api/telemetry` จน `upstreams` ว่างติดกัน 3 วินาที (ไม่มีคำขอที่ค้างส่งอยู่มาเขียนสถิติ · สูงสุด 30 วินาที) → **R** อีกครั้ง · ไม่ใช้การ RESUME เปล่า ๆ ในการเก็บกวาด · TC-SYS-2 เปิด `mock-ai-1` คืน · TC-G5-3 · TC-SYS-4 คืน `web` เป็นค่า `.env` เดิม ใน `afterEach` |
| การรอ | รอสถานะสุดท้ายด้วยการ poll `result-row` (หน้าเว็บดึง `GET /api/items` ทุก 1 วินาที) สูงสุด 60 วินาที (TC ที่ระบุใน 2 ใช้นานกว่า) · ไม่ใช้ `sleep` ตายตัวในการตรวจผล |
| ข้อมูลสร้างสถานะล่วงหน้า | กรณีที่ต้องมีรายการจำนวนมาก (G6 · G10 · TC-UI-1) ส่งผ่าน `POST /api/batches` ด้วย session ของผู้ส่งงานก่อนเริ่มอัดภาพ แล้วตรวจผลผ่านหน้าเว็บ |
| วันของรายงาน | helper `avoidMidnight()`: ถ้าเวลา Asia/Bangkok อยู่ระหว่าง 23:50:00–23:59:59 รอถึง 00:00:30 ก่อนสร้างข้อมูล · หลังสร้างข้อมูล TC รายงานตรวจว่า `received_at` ของทุกรายการ (จาก `GET /api/items`) เป็นวันเดียวกันตามเวลาไทย ถ้าไม่ใช่ให้สร้างข้อมูลใหม่ 1 ครั้ง |

## 2. สภาพแวดล้อมและเงื่อนไขก่อนรัน

| เรื่อง | ค่า |
|---|---|
| เครื่อง | Windows 11 + Docker Desktop (local) · GitHub Actions `ubuntu-latest` (CI) |
| การเปิดระบบ | `cd hw/app; Copy-Item .env.example .env; docker compose -p supporttriage34 up -d --build` → poll `GET http://127.0.0.1:3430/api/health` จนได้ 200 |
| `.env` | ค่าของ `.env.example`: `AI_MODE=mock` · `AI_BASE_URL=http://nginx:8080` · `AI_API_KEY=mock-only-not-a-secret` · `ENABLE_TEST_API=1` · `TEST_KEY=hw-test-key` · `BUG_MODE=0` · `MOCK_DELAY_MS=200` · `DISPATCH_CONCURRENCY=8` |
| ไฟล์ fixture (อยู่ใน `hw/test/` ไม่แก้ `hw/app`) | `e2e/fixtures/stub-ai.mjs` (เซิร์ฟเวอร์ OpenAI-compatible ตาม DESIGN 6.2 พร้อม logprobs · บันทึกทุกคำขอ (path · `Authorization` · `user` content) ที่ `GET /_log` · พฤติกรรมตามคำในข้อความ: `stub-broken` ปิดการเชื่อมต่อหลัง chunk แรก · `stub-badjson` ส่งข้อความที่ไม่ใช่ JSON แล้ว `[DONE]` · `stub-slow58` / `stub-slow62` ส่ง `[DONE]` ที่ 58 / 62 วินาที · อื่น ๆ ตอบเหมือน mock) · `e2e/fixtures/compose.stub.yml` (เพิ่ม service `stub-ai` จาก `node:22-alpine` mount `stub-ai.mjs` · CPU 0.25 · memory 128 MB) · `e2e/fixtures/env/*.yml` (override `environment:` ของ `web` ต่อกรณี) |
| การเปลี่ยนค่าแวดล้อมของ `web` | `docker compose -p supporttriage34 --project-directory hw/app -f hw/app/docker-compose.yml -f hw/test/e2e/fixtures/compose.stub.yml -f hw/test/e2e/fixtures/env/<กรณี>.yml up -d web stub-ai` (ค่าใน `environment:` ของ override ชนะ `env_file`) → poll health · คืนค่า: `up -d --force-recreate web` ด้วยไฟล์หลักไฟล์เดียว แล้ว `rm -sf stub-ai` |
| URL | เว็บ `http://127.0.0.1:3430` · Dashboard ออฟไลน์ `http://127.0.0.1:8770` |
| บัญชี | `staff1` (U1) · `staff2` (U2) · `reviewer1` · `admin1` · รหัส `Hw-test-pass` |
| เครื่องมือ | Node.js 22 · `@playwright/test` (Chromium) · `ffmpeg` / `ffprobe` (แปลงและตรวจ GIF) · `docker compose` (TC-SYS-2 · TC-SYS-3 · TC-SYS-4 · TC-G5-3) |
| พอร์ตร่วม | พอร์ต 3430 ใช้ร่วมกับอีกแทร็ก → ก่อนเปิด stack ต้องถือล็อก `final-homework/.stack-lock` และปล่อยหลัง `docker compose -p supporttriage34 down` |
| การตั้ง Playwright | `workers: 1` · `retries: 0` สำหรับรอบที่นับผล · `video: 'on'` 960 × 540 และ viewport 960 × 540 (ตาม brief ระยะ D4) · `timeout` ต่อ TC 120 วินาที · ยกเว้น TC ระดับ API ที่ใช้เวลาจริงเกิน 60 วินาที (P2 ทั้งหมด): TC-G10-1 240 วินาที · TC-G10-2 300 วินาที · TC-UI-1 240 วินาที · TC-SYS-4 480 วินาที · TC-G5-3 480 วินาที |

**เงื่อนไขก่อนรันแยกตามรอบ** (ใช้แทน PRE-0 เดิม)

| รหัส | ใช้กับ | เงื่อนไข |
|---|---|---|
| **PRE-D4** | รอบ D4 ทุก TC ยกเว้น TC-DASH-1 | stack เปิดด้วย `.env.example` · ตรวจค่าที่ใช้จริง: `build-stamp` มี `hw-34b-cy2t4i · mock` และ `docker compose -p supporttriage34 exec -T web printenv BUG_MODE` = `0` · `GET /api/health` = 200 · **R** ได้ 200 · Dispatcher ไม่หยุด |
| **PRE-D5** | รอบ D5 (ชุดเดียวกัน) | เหมือน PRE-D4 แต่ `.env` มี `BUG_MODE=1` · ต้อง `up -d --force-recreate web` หลังแก้ `.env` และตรวจ `printenv BUG_MODE` = `1` ก่อนรัน · ผลนับ "กติกาที่จับได้" แบบไม่ซ้ำ (นับรหัสกติกา R1–R4 · G3–G6 ที่มี TC ไม่ผ่านอย่างน้อย 1 ข้อ ไม่ใช่นับจำนวน TC) · คืน `BUG_MODE=0` และ recreate หลังจบ |
| **PRE-DASH** | TC-DASH-1 | ไม่ต้องใช้ stack · `python hw/app/dashboard/serve.py --port 8770` (ไม่มี agent) ตอบ HTTP 200 |

ในตาราง 4 คำว่า **PRE** หมายถึง PRE-D4 (หรือ PRE-D5 เมื่อรัน D5)

## 3. ข้อมูลทดสอบ

ใช้ข้อมูลจาก `hw/docs/TEST-DATA.md` เป็นหลัก ทุกบรรทัดใช้รูปแบบจำลอง `[[<CATEGORY>:<conf_pct>:<reply_len>]] <ข้อความ>` · ไม่มีส่วนนำ = `ORDER` · 90 · 120

| ชื่อ | ค่า | ใช้ใน |
|---|---|---|
| `OKLINE(n)` | `[[ORDER:90:120]] ok NN` | G9 · G10 · G11 · UI-1 |
| `WARNLINE(n)` | `[[ORDER:59:120]] warn NN` | G9 · G10 · G11 · UI-1 |
| `ALERTLINE(n)` | `[[REFUND:90:120]] alert NN` | G9-3 · UI-1 |
| `Q(n)` | `[[ORDER:90:120]] queued NN` | G6 |
| `LONG(n)` | `[[ORDER:90:2000]] long NN` (สตรีม 200 chunk ≈ 20 วินาที → ค้าง `PROCESSING`) | G6-2 |
| `L499` · `L500` · `L501` | `"[[ORDER:90:120]] " + "a" × 499 / 500 / 501` | G2 · SYS-4 |
| `TH500` · `TH501` | `"ก่" × 250` (500 code point) · `TH500 + "x"` | G2-4 |
| `EM500` · `EM501` | `"👍🏽" × 250` (500 code point) · `EM500 + "a"` | G2-4 |
| `fail2` · `poison` | `[[ORDER:90:120]] fail2 where is my order` · `[[ORDER:90:120]] poison where is my order` | G5 · G8-4 · G11 |
| `stub-*` | `[[ORDER:90:120]] stub-broken order` · `stub-badjson order` · `stub-slow58 order` · `stub-slow62 order` · `stub-ok order` | G5-3 |
| เหตุผลแก้ผล | `too short` (9) · `   too short   ` (9 หลังตัด) · `wrong cat!` (10) · `wrong cat!!` (11) · `หมวดผิดครับ` (11 code point) | G8 |

- สร้างข้อความยาวและข้อความไทย/emoji ในสคริปต์ Node (UTF-8) เท่านั้น ห้ามส่งผ่านอาร์กิวเมนต์ shell ของ Windows (EXPLORATION CH-6 พบว่าถูกแปลงเป็น `?`)
- `data-upstream` ตรวจด้วยพอร์ตท้าย `:8001` / `:8002` ของที่อยู่ **สุดท้าย** (IP ของ network compose เปลี่ยนได้ · EXPLORATION OBS-2)
- คำย่อในตาราง: **R** = `POST /api/test/reset` · **PAUSE / RESUME** = `POST /api/test/dispatcher {"paused":true|false}` · **ส่ง UI** = กรอก `submit-text` (บรรทัดคั่นด้วย `\n`) แล้วกด `submit-send` · **ส่ง API** = `POST /api/batches {"lines":[...],"urgent":bool}` ด้วย session ผู้ส่งงาน · **รับ** = response 201 และ `items` เท่าจำนวนบรรทัด · **รอจบ** = รอจน `result-row` ทุกแถวมี `data-status` เป็นสถานะสุดท้าย (≤ 60 วินาที)

### 3.1 ตารางจับคู่รหัสใน TEST-DATA กับรหัสในแผน

รหัสใน `hw/docs/TEST-DATA.md` ใช้เป็นชื่อชุดข้อมูล อ่านเป็น `TD-<รหัส>` (เช่น `TD-G2-2`) เพื่อไม่สับสนกับรหัส TC ของแผนนี้ · รหัสขั้นต่ำของโจทย์ข้อ 5 (★) ตรงกันทั้งสองเอกสาร

| ข้อมูล (TD) | TC ในแผน | ข้อมูล (TD) | TC ในแผน |
|---|---|---|---|
| TD-R1-1 – TD-R1-5 · TD-R2-* · TD-R3-* · TD-R4-1 – TD-R4-4 · TD-PRI-1 · TD-PRI-2 · TD-SSE-1 | รหัสเดียวกัน | TD-R4-5 · TD-R4-6 | TC-R4-5 |
| TD-PRI-3 · TD-PRI-4 | TC-PRI-3 | TD-G1-1 · TD-G1-4 | TC-G1-1 |
| TD-G1-2 · TD-G1-3 | TC-G1-2 | TD-G2-1 · TD-G2-2 · TD-G2-6 | TC-G2-1 |
| TD-G2-3 | TC-G2-2 | TD-G2-4 · TD-G2-5 | TC-G2-3 |
| TD-G2-7 · TD-G2-8 · TD-G2-9 | TC-G2-4 | TD-G3-1 · TD-G3-2 | TC-G3-1 · TC-G3-2 |
| TD-G3-3 · TD-G3-4 | TC-G3-3 | TD-G4-1 · TD-G4-2 · TD-G4-3 | TC-G4-1 · TC-G4-2 · TC-G4-3 |
| TD-G5-1 · TD-G5-2 · TD-G5-3 | TC-G5-1 | TD-G6-1 · TD-G6-2 | TC-G6-1 |
| TD-G6-3 | TC-G6-2 | TD-G6-4 | TC-G6-3 |
| TD-G6-5 · TD-G6-6 | TC-G6-4 | TD-G8-1 · TD-G8-4 | TC-G8-1 |
| TD-G8-2 | TC-G8-2 | TD-G8-3 · TD-G8-5 | TC-G8-3 |
| TD-G8-6 · TD-G8-7 | TC-G8-4 | TD-G9-1 · TD-G10-2 | TC-G9-1 |
| TD-G9-2 | TC-G9-2 | TD-G9-3 · TD-G9-4 | TC-G9-3 |
| TD-G9-5 · TD-G11-1 | TC-G11-1 | TD-G9-6 | ไม่อยู่ใน E2E (unit test ฝั่งเว็บ) |
| TD-G10-1 · TD-G10-3 | TC-G10-1 | TD-G12-1 · TD-G12-5 | TC-G12-1 |
| TD-G12-2 | TC-G12-2 | TD-G12-3 · TD-G12-4 | TC-G12-3 |
| TD-SYS-1 · TD-SYS-2 | TC-SYS-1 · TC-SYS-2 | TD-SYS-3 · TD-SYS-4 | TC-SYS-3 |
| TD-SYS-5 | TC-UI-1 | (ไม่มีใน TEST-DATA) | TC-R1-6 · TC-G4-4 · TC-G5-2 · TC-G5-3 · TC-G10-2 · TC-SYS-4 · TC-DASH-1 · TC-LOGIN-1 |

## 4. Test Case

รวม **61 Test Case** · Test Case ขั้นต่ำของโจทย์ข้อ 5 หัวข้อ 9 ครบ **18 รหัส** (ทำเครื่องหมาย ★)

### 4.1 การเข้าสู่ระบบ

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-LOGIN-1 | ล็อกอินครบ 4 บัญชี รหัสผิดเข้าไม่ได้ และข้อความไม่มีส่วนนำได้ `OK` | FR-01 · FR-15 · FR-19 · BR-G12 | PRE · R · ยังไม่ล็อกอิน | 1) `/login` กรอก `staff1` / `wrong-pass` กด `login-submit` 2) ล็อกอิน `staff1` / `Hw-test-pass` 3) ส่ง UI `where is my order` รอจบ 4) `logout` 5) ล็อกอิน `staff2` · `reviewer1` · `admin1` ทีละบัญชีแล้ว `logout` 6) เปิด `/results` หลัง `logout` | 1) อยู่ `/login` · `login-error` มองเห็นและไม่ว่าง · ไม่มี cookie session 2) ไป `/submit` 3) รับ (201) · แถว `data-status="OK"` (`ORDER` · 90 · 120 ค่าเริ่มต้น) 5) `staff2` → `/submit` · `reviewer1` → `/results` · `admin1` → `/telemetry` · ทุกหน้า `build-stamp` มี `hw-34b-cy2t4i` · `mock` · รหัส commit 7 ตัว · เวลา UTC 6) ถูกพากลับ `/login` | P1 | `e2e/access.spec.ts` |

### 4.2 กติกาสถานะ R1–R4 · G7 · SSE

เงื่อนไขก่อนของทุกแถวในตารางนี้: PRE · R · ล็อกอิน `staff1` · ขั้นตอนพื้นฐาน = ส่ง UI 1 ชุดปกติ (ต้อง **รับ** 201) แล้วรอจบที่ `/results` · ผลที่คาดทุกแถวรวม `data-original-status` = `data-status` · `data-attempts="1"` · `data-unit="U1"`

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน (บรรทัดที่ส่ง) | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-R1-1 ★ | R1 เรื่องเงินต่ำกว่าเส้น 74 | BR-R1 · FR-08 | ข้างบน | `[[REFUND:74:120]] refund please` | `data-status="WARN"` | P1 | `e2e/rules.spec.ts` |
| TC-R1-2 ★ | R1 เท่ากับเส้น 75 และการแปลง `answer` | BR-R1 · FR-07 · FR-08 · FR-19 | ข้างบน | `[[REFUND:75:120]] refund please` แล้วคลิก `result-link` | `data-status="ALERT"` · หน้ารายละเอียดแสดง `REFUND · check_refund_policy` · `75%` · `120 ตัวอักษร` | P1 | `e2e/rules.spec.ts` |
| TC-R1-3 ★ | R1 สูงกว่าเส้น 76 | BR-R1 · FR-08 | ข้างบน | `[[REFUND:76:120]] refund please` | `ALERT` | P1 | `e2e/rules.spec.ts` |
| TC-R1-4 ★ | R1 หมวด CANCEL ที่ 75 | BR-R1 · FR-08 | ข้างบน | `[[CANCEL:75:120]] cancel fee?` | `ALERT` | P1 | `e2e/rules.spec.ts` |
| TC-R1-5 ★ | R1 หมวด PAYMENT ที่ 75 | BR-R1 · FR-08 | ข้างบน | `[[PAYMENT:75:120]] card declined` | `ALERT` | P1 | `e2e/rules.spec.ts` |
| TC-R1-6 | R1 ต่ำกว่าเส้นใน CANCEL และ PAYMENT | BR-R1 · FR-08 | ข้างบน | ชุดเดียว 2 บรรทัด: `[[CANCEL:74:120]] cancel fee?` · `[[PAYMENT:74:120]] card declined` | `data-item=1` `WARN` · `data-item=2` `WARN` (ไม่ใช่ `OK` แม้ 74 ≥ 60) | P1 | `e2e/rules.spec.ts` |
| TC-R2-1 ★ | R2 หมวดอื่นต่ำกว่าเส้น 59 | BR-R2 · FR-08 | ข้างบน | `[[ORDER:59:120]] where is it` | `WARN` | P1 | `e2e/rules.spec.ts` |
| TC-R2-2 ★ | R2 เท่ากับเส้น 60 | BR-R2 · FR-08 | ข้างบน | `[[ORDER:60:120]] where is it` | `OK` | P1 | `e2e/rules.spec.ts` |
| TC-R2-3 ★ | R2 สูงกว่าเส้น 61 | BR-R2 · FR-08 | ข้างบน | `[[ORDER:61:120]] where is it` | `OK` | P1 | `e2e/rules.spec.ts` |
| TC-R3-1 ★ | R3 คำตอบร่างต่ำกว่าเส้น 19 | BR-R3 · FR-08 | ข้างบน | `[[ORDER:90:19]] where is it` | `WARN` | P1 | `e2e/rules.spec.ts` |
| TC-R3-2 ★ | R3 เท่ากับเส้น 20 | BR-R3 · FR-08 | ข้างบน | `[[ORDER:90:20]] where is it` | `OK` | P1 | `e2e/rules.spec.ts` |
| TC-R3-3 ★ | R3 สูงกว่าเส้น 21 | BR-R3 · FR-08 | ข้างบน | `[[ORDER:90:21]] where is it` | `OK` | P1 | `e2e/rules.spec.ts` |
| TC-R4-1 ★ | R4 L ต่ำกว่าเส้น (4) | BR-R4 · FR-08 | ข้างบน | `help` | `INVALID` (ถูกส่งไปประมวลผลจริง `data-attempts="1"`) | P1 | `e2e/rules.spec.ts` |
| TC-R4-2 ★ | R4 L เท่ากับเส้น (5) | BR-R4 · FR-08 | ข้างบน | `helps` | `OK` | P1 | `e2e/rules.spec.ts` |
| TC-R4-3 ★ | R4 L สูงกว่าเส้น (6) | BR-R4 · FR-08 | ข้างบน | `help!!` | `OK` | P1 | `e2e/rules.spec.ts` |
| TC-R4-4 ★ | R4 หมวดนอก 11 หมวด | BR-R4 · FR-07 · FR-08 | ข้างบน | 1) ส่ง `[[BILLING:90:120]] refund please` รอจบ 2) คลิก `result-link` ของแถวนั้น | 1) `INVALID` 2) หน้ารายละเอียดแสดงหมวด `BILLING` ตามจริง และ `item-status` = `INVALID` | P1 | `e2e/rules.spec.ts` |
| TC-R4-5 | R4 ตัดช่องว่างหัวท้ายก่อนนับ L และไม่นับส่วนนำ | BR-R4 · BR-G7 · FR-08 | ข้างบน | ชุดเดียว 2 บรรทัด: `   help   ` (ช่องว่างหัวท้าย 3 ตัว) · `[[REFUND:90:120]]  helps ` (ช่องว่างหลังส่วนนำ 2 ตัว) | `data-item=1` `INVALID` (L 4) · `data-item=2` `ALERT` (L 5) | P1 | `e2e/rules.spec.ts` |
| TC-PRI-1 ★ | G7 R1 + R3 → ALERT | BR-G7 · BR-R1 · BR-R3 · FR-08 | ข้างบน | `[[PAYMENT:90:10]] card declined` | `ALERT` | P1 | `e2e/rules.spec.ts` |
| TC-PRI-2 ★ | G7 R1 + R4 → INVALID | BR-G7 · BR-R4 · FR-08 | ข้างบน | `[[REFUND:90:120]] hi` (L 2) | `INVALID` | P1 | `e2e/rules.spec.ts` |
| TC-PRI-3 | G7 R2 + R3 และ R4 + R3 | BR-G7 · BR-R2 · BR-R3 · BR-R4 · FR-08 | ข้างบน | ชุดเดียว 2 บรรทัด: `[[ORDER:59:10]] where is it` · `[[BILLING:10:5]] where is it` | `data-item=1` `WARN` · `data-item=2` `INVALID` | P1 | `e2e/rules.spec.ts` |
| TC-SSE-1 ★ | คำตอบร่างสตรีมทีละ chunk และ `data-ttft-ms` | FR-10 · FR-06 · FR-07 (ข้อมูลประกอบ NFR-01) | PRE · R · `staff1` · **PAUSE** | 1) ส่ง UI `[[ORDER:90:120]] where is it` 2) เปิด `/items/<id>` จาก `result-link` (สถานะ `QUEUED`) 3) ติดตัวสังเกต (`MutationObserver`) ที่ `reply-draft` เก็บ [ความยาว · สถานะ] 4) **RESUME** 5) รอ `item-status` เป็นสถานะสุดท้าย | ก่อน RESUME `reply-draft` ว่าง · ความยาวที่บันทึกเพิ่มขึ้น **≥ 3 ครั้ง** ขณะ `item-status` ยังไม่ใช่สถานะสุดท้าย (คาด 12 ครั้ง ครั้งละ 10) · สุดท้าย `reply-draft` = `x` × 120 · `data-ttft-ms` ตรง `^\d+$` และ > 0 (คาด ~200) · สถานะ `OK` · (ค่า TTFT ครั้งเดียวในโหมดจำลองเป็นข้อมูลประกอบ ไม่ใช่การพิสูจน์ p95 ของ NFR-01 ซึ่งวัดในระยะ C) | P1 | `e2e/sse.spec.ts` |

### 4.3 การตรวจชุด G1 · G2 · G3

เงื่อนไขก่อนของทุกแถว: PRE · R · ล็อกอิน `staff1` · "ไม่มีรายการถูกบันทึก" ตรวจด้วย `/results` มี `result-row` 0 แถว (และ `GET /api/items` ว่าง) · ทุกการส่งที่ "รับ" ตรวจ 201 + `items`

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-G1-1 | G1 ชุดว่าง (0) และ 31 รายการถูกปฏิเสธทั้งชุด | BR-G1 · FR-02 · FR-03 | ข้างบน | 1) ส่ง UI โดย `submit-text` ว่าง 2) ส่ง API `{"lines":[]}` 3) ส่ง UI 31 บรรทัด `[[ORDER:90:120]] order number 01` … `31` 4) ส่ง API ชุดเดียวกัน 31 บรรทัด | 1) `submit-error` มีข้อความ 2) HTTP 400 · body `rule` = `G1` (แยกจากกรณีข้อความว่างของ G2) 3) `submit-error` มีข้อความ (อ้าง 30) 4) HTTP 400 `rule` = `G1` · `/results` 0 แถว | P1 | `e2e/submit-validation.spec.ts` |
| TC-G1-2 | G1 29 และ 30 รายการถูกรับ | BR-G1 · FR-02 · FR-04 | ข้างบน + **PAUSE** | 1) ส่ง UI 29 บรรทัด `… order number 01–29` 2) ส่ง UI 30 บรรทัด `… 01–30` | 201 `items` 29 และ 201 `items` 30 · `submit-error` ว่างทั้ง 2 ครั้ง · `/results` 59 แถว `data-status="QUEUED"` · `data-unit="U1"` · `data-item` 1–29 และ 1–30 | P1 | `e2e/submit-validation.spec.ts` |
| TC-G2-1 | G2 ข้อความ 1 · 2 · 499 · 500 ตัวอักษรถูกรับ (ส่วนนำไม่นับ) | BR-G2 · BR-R4 · FR-02 | ข้างบน | 1) ส่ง UI `L499` + `[[ORDER:90:120]] where is it` 2) ส่ง UI `L500` + `[[ORDER:90:120]] where is it` 3) ส่ง UI `"a" × 500` (ไม่มีส่วนนำ) 4) ส่ง UI 2 บรรทัด `a` · `ab` (L 1 · 2) | รับทุกชุด (201 `items` 2 · 2 · 1 · 2) · `/results` 7 แถว · รอจบ: แถวจากขั้น 1–3 เป็น `OK` · `a` และ `ab` เป็น `INVALID` (ผ่าน G2 แต่เข้า R4) | P1 | `e2e/submit-validation.spec.ts` |
| TC-G2-2 | G2 ข้อความ 501 ตัวอักษรถูกปฏิเสธทั้งชุด | BR-G2 · FR-03 | ข้างบน | 1) ส่ง UI `L501` + `[[ORDER:90:120]] where is it` 2) ส่ง API `["a" × 501]` | 1) `submit-error` อ้างบรรทัดที่ 1 และ 500 2) HTTP 400 `rule` = `G2` · `/results` 0 แถว (บรรทัดที่ถูกต้องในชุดก็ไม่ถูกบันทึก) | P1 | `e2e/submit-validation.spec.ts` |
| TC-G2-3 | G2 ข้อความ 0 ตัวอักษร (บรรทัดว่าง / มีแต่ช่องว่าง / มีแต่ส่วนนำ) ถูกปฏิเสธ · บรรทัดว่างท้ายสุดไม่นับ | BR-G2 · FR-03 | ข้างบน | 1) ส่ง UI `where is it` · `` · `helps` 2) ส่ง UI `where is it` · `     ` · `helps` 3) ส่ง UI `[[ORDER:90:120]] ` 4) ส่ง UI `where is it` · `helps` · `` (Enter ท้ายสุด) | 1–3) `submit-error` มีข้อความทุกครั้ง · ไม่มีแถวใหม่ 4) รับ 201 `items` 2 · `/results` 2 แถว | P1 | `e2e/submit-validation.spec.ts` |
| TC-G2-4 | G2 นับเป็น Unicode code point (ไทย · emoji) | BR-G2 · FR-02 · FR-03 | ข้างบน | ส่ง UI ทีละชุด: `TH500` · `TH501` · `EM500` · `EM501` | `TH500` รับ 201 · `TH501` `submit-error` · `EM500` รับ 201 · `EM501` `submit-error` · `/results` 2 แถว | P2 | `e2e/submit-validation.spec.ts` |
| TC-G3-1 | G3 ชุดด่วน 4 รายการ (ต่ำกว่าเส้น) | BR-G3 · FR-02 | ข้างบน + **PAUSE** | ติ๊ก `submit-urgent` · ส่ง UI 4 บรรทัด `[[REFUND:90:120]] urgent refund 1` … `4` | รับ 201 `items` 4 · 4 แถว `data-urgent="true"` | P1 | `e2e/submit-validation.spec.ts` |
| TC-G3-2 | G3 ชุดด่วน 5 รายการ (เท่ากับเส้น) | BR-G3 · FR-02 | ข้างบน + **PAUSE** | ติ๊ก `submit-urgent` · ส่ง UI 5 บรรทัด `… urgent refund 1–5` | รับ 201 `items` 5 · 5 แถว `data-urgent="true"` | P1 | `e2e/submit-validation.spec.ts` |
| TC-G3-3 | G3 ชุดด่วน 6 รายการถูกปฏิเสธ · 6 รายการแบบปกติรับ | BR-G3 · FR-03 | ข้างบน + **PAUSE** | 1) ติ๊ก `submit-urgent` · ส่ง UI 6 บรรทัด `… urgent refund 1–6` 2) ส่ง API ชุดเดียวกัน `urgent: true` 3) เอาติ๊กออก · ส่ง UI 6 บรรทัดเดิม | 1) `submit-error` อ้าง 5 รายการ 2) HTTP 400 `rule` = `G3` 3) รับ 201 `items` 6 · 6 แถว `data-urgent="false"` · ไม่มีแถว `data-urgent="true"` | P1 | `e2e/submit-validation.spec.ts` |

### 4.4 ลำดับการหยิบ G4

เงื่อนไขก่อนของทุกแถว: PRE · R · **PAUSE** · ล็อกอิน `staff1` · ทุกบรรทัดเป็น `[[ORDER:90:120]] <ป้าย>` · ส่ง UI ตามลำดับ แล้ว **RESUME** และรอจบ · ผลตรวจจากการเรียง `result-row` ตาม `data-seq`

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด (เรียงตาม `data-seq`) | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-G4-1 | G4 ด่วนเกิน 4 ติดกันขณะมีปกติรอ (V9) | BR-G4 · FR-05 | ข้างบน | ปกติ 10 (`normal 01–10`) → ด่วน 5 (`urgent A1–A5`) → ด่วน 5 (`urgent B1–B5`) → RESUME | seq 1–4 = A1–A4 · 5 = normal 01 · 6–9 = A5 B1 B2 B3 · 10 = normal 02 · 11–12 = B4 B5 · 13–20 = normal 03–10 · ไม่มีด่วนติดกันเกิน 4 ก่อน seq 13 · ด่วนทุกรายการ seq < seq ของ normal 03 | P1 | `e2e/dispatcher-order.spec.ts` |
| TC-G4-2 | G4 ไม่มีปกติรอ ด่วนติดกันไม่จำกัด | BR-G4 · FR-05 | ข้างบน | ด่วน 5 (`A1–A5`) → ด่วน 5 (`B1–B5`) → RESUME | seq 1–10 = A1–A5 B1–B5 (ด่วน 10 ติดกัน) | P1 | `e2e/dispatcher-order.spec.ts` |
| TC-G4-3 | G4 ด่วนติดกัน 3 (ต่ำกว่าเส้น) | BR-G4 · FR-05 | ข้างบน | ปกติ 2 (`normal 01–02`) → ด่วน 3 (`A1–A3`) → RESUME | seq 1–3 = A1–A3 · 4–5 = normal 01–02 | P1 | `e2e/dispatcher-order.spec.ts` |
| TC-G4-4 | G4 ด่วนติดกัน 4 พอดี แล้วด่วนที่ 5 ต้องรอปกติ 1 รายการ | BR-G4 · FR-05 | ข้างบน | ปกติ 2 (`normal 01–02`) → ด่วน 5 (`A1–A5`) → RESUME | seq 1–4 = A1–A4 · 5 = normal 01 · 6 = A5 · 7 = normal 02 | P1 | `e2e/dispatcher-order.spec.ts` |

### 4.5 ลองซ้ำ G5 และส่งใหม่

จำนวนความพยายามบนหน้ารายละเอียดนับจาก `attempt-row` ภายใน `attempt-log`

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-G5-1 | G5 สถานการณ์รวม V10: ล้ม 2 ครั้งแล้วสำเร็จ · ล้ม 3 ครั้ง · สำเร็จครั้งแรก ในชุดเดียว | BR-G5 · FR-06 · FR-19 | PRE · R · `staff1` | 1) ส่ง UI ชุดเดียว 3 บรรทัด: `fail2` · `poison` · `[[ORDER:90:120]] where is it` 2) รอจบ แล้วรออีก 5 วินาที 3) เปิดรายละเอียดของแต่ละแถว · `GET /api/items/<id แถว 2>` | แถว 1 `OK` · `data-attempts="3"` · `attempt-row` 3 แถว (HTTP 500 · 500 · 200) · แถว 2 `ERROR` · `data-original-status="ERROR"` · `data-attempts="3"` (ไม่เพิ่มหลังรอ · ไม่มีครั้งที่ 4) · `attempt-row` 3 แถว HTTP 500 ทั้งหมด · API `answer` = `null` · แถว 3 `OK` · `data-attempts="1"` · `attempt-row` 1 แถว | P1 | `e2e/retry.spec.ts` |
| TC-G5-2 | ส่งใหม่รายการ ERROR ที่เป็นชุดด่วน: คงธงด่วน · สร้างชุดใหม่ · เฉพาะหน่วยงานตัวเอง | FR-16 · BR-G5 · BR-G12 · FR-19 | PRE · R · `staff1` · มี session `staff2` | 1) ติ๊ก `submit-urgent` ส่ง UI 1 บรรทัด `[[ORDER:90:120]] poison urgent order` รอจบ (จด `id` และ `batch_id`) 2) เปิดรายละเอียด กด `resubmit` 3) รอจบ 4) `staff2` `POST /api/items/<id เดิม>/resubmit` 5) `GET /api/items` | 1) `ERROR` · `data-attempts="3"` · `data-urgent="true"` 2–3) มีแถวใหม่ (`id` ใหม่ · `batch_id` ใหม่ ≠ เดิม · `data-item="1"` · ข้อความเดิม · `data-urgent="true"`) จบ `ERROR` `data-attempts="3"` · แถวเดิมยัง `ERROR` และยังอยู่ 4) HTTP 403 5) มี 2 รายการ (ไม่มีรายการจากขั้น 4) | P1 | `e2e/retry.spec.ts` |
| TC-G5-3 | G5 ความล้มเหลวชนิดอื่น: สตรีมขาด · JSON แปลงไม่ได้ · หมดเวลา 60 วินาที (ใต้/เหนือเส้น) | BR-G5 · FR-06 · FR-07 | PRE · R · เปลี่ยน `web` ให้ `AI_BASE_URL=http://stub-ai:8090` (`env/stub-mock.yml` · โหมด mock คงเดิม) · `staff1` | 1) ส่ง API ชุดเดียว 5 บรรทัด: `stub-broken` · `stub-badjson` · `stub-slow58` · `stub-slow62` · `stub-ok` 2) รอจบ (สูงสุด 300 วินาที) 3) อ่าน `GET /api/items/<id>` ทุกแถว 4) (`afterEach`) คืน `web` เป็น `.env` เดิม · ลบ `stub-ai` · ตรวจ `build-stamp` = `mock` | `stub-broken` → `ERROR` · `attempts` 3 · `error` = `stream_broken` · `answer` = `null` · `stub-badjson` → `ERROR` · 3 · `unparseable_json` · `answer` = `null` · `stub-slow58` (จบที่ 58 วินาที < 60) → `OK` · `attempts` 1 · `stub-slow62` (เกิน 60) → `ERROR` · 3 · `timeout` · `attempt_log` 3 แถว ไม่มีครั้งที่ 4 · `stub-ok` → `OK` · 1 · `GET /_log` ของ stub มีคำขอของ `stub-slow62` 3 ครั้งพอดี | P2 | `e2e/retry-stub.spec.ts` |

### 4.6 เพดาน 429 · G6

เงื่อนไขก่อนของทุกแถว: PRE · R · **PAUSE** · session `staff1` (UI และ API) · session `admin1` (อ่าน `telemetry-pending`) · ทุกบรรทัด `Q(n)` · "เติมคิวถึง X" = ส่ง API ชุดปกติขนาด ≤ 30 จนได้ P = X

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-G6-1 | G6 P + n = 199 และ 200 ถูกรับ | BR-G6 · FR-02 · FR-14 | ข้างบน · เติมคิวถึง 180 | 1) ส่ง UI 19 บรรทัด 2) `admin1` เปิด `/telemetry` 3) ส่ง UI 1 บรรทัด 4) รีโหลด `/telemetry` | 1) รับ 201 `items` 19 · `submit-error` ว่าง 2) `telemetry-pending` = `199` 3) รับ 201 `items` 1 4) `telemetry-pending` = `200` | P1 | `e2e/capacity.spec.ts` |
| TC-G6-2 | G6 P = 200 ที่รวม `PROCESSING` และรวมข้ามหน่วยงาน → n 1 ได้ 429 · `Retry-After: 60` · ด่วนยังรับ | BR-G6 · BR-G3 · FR-02 · FR-03 · FR-05 · FR-14 | ข้างบน · ไม่เติมคิวแบบเดิม แต่: a) `staff2` ส่ง API `LONG(1–8)` (U2) b) **RESUME** รอจน 8 แถวเป็น `PROCESSING` (8 slot เต็ม) c) **PAUSE** (รายการที่กำลังส่งทำต่อ ~20 วินาที) d) `staff1` ส่ง API `Q` รวม 192 (U1 · 30 × 6 + 12) | ทำขั้น 1–4 ภายใน 15 วินาทีหลังขั้น c: 1) ยืนยัน 8 แถว `PROCESSING` (U2) + 192 แถว `QUEUED` (U1) และ `telemetry-pending` = `200` 2) ส่ง UI 1 บรรทัด (U1) 3) ส่ง API 1 บรรทัด (U1) 4) ติ๊ก `submit-urgent` ส่ง UI 5 บรรทัด `[[REFUND:90:120]] urgent 1–5` | 1) P = 200 นับทั้ง `PROCESSING` และทั้ง 2 หน่วยงาน 2) `submit-error` มี "คิวเต็ม" และ 1 นาที/60 วินาที 3) HTTP **429** · header `Retry-After: 60` · body `code` = `queue_full` 4) รับ 201 `items` 5 · `data-urgent="true"` · หลังขั้น 2–4 `telemetry-pending` ยัง `200` · แถวปกติยัง 200 | P1 | `e2e/capacity.spec.ts` |
| TC-G6-3 | G6 ชุดด่วนรับเสมอเมื่อคิวเต็ม (`QUEUED` ล้วน) และไม่ถูกนับใน P | BR-G6 · BR-G3 · FR-02 | ข้างบน · เติมคิวถึง 200 | 1) ส่ง UI ปกติ 1 บรรทัด 2) ติ๊ก `submit-urgent` ส่ง UI 5 บรรทัด `[[REFUND:90:120]] urgent 1–5` 3) อ่าน `telemetry-pending` และนับ `result-row` | 1) `submit-error` "คิวเต็ม" 2) รับ 201 · 5 แถวใหม่ `data-urgent="true"` 3) `telemetry-pending` = `200` · `result-row` 205 แถว | P1 | `e2e/capacity.spec.ts` |
| TC-G6-4 | G6 สูตร `Retry-After` ที่ขอบการปัดขึ้น | BR-G6 | ข้างบน · เติมคิวถึง 200 | ส่ง API ชุดปกติ n = 1 · 8 · 9 · 30 ทีละชุด | n 1 (201) → 429 `Retry-After: 60` · n 8 (208) → 429 `Retry-After: 60` · n 9 (209) → 429 `Retry-After: 120` · n 30 (230) → 429 `Retry-After: 240` · `result-row` ยัง 200 แถว | P1 | `e2e/capacity.spec.ts` |

### 4.7 การแก้ผล G8

เงื่อนไขก่อนของทุกแถว (ยกเว้นระบุ): PRE · R · `staff1` ส่ง API `[[ORDER:59:120]] where is it` รอจบเป็น `WARN` (จด `id` จาก response) · ล็อกอิน `reviewer1` ที่ `/results` · "แก้ผล" = คลิก `override-open` ในแถวที่เลือกด้วย `id` (ลิงก์ `result-link` = `/items/<id>`) → เลือก `override-status` → กรอก `override-reason` → คลิก `override-submit`

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-G8-1 | G8 เหตุผล 9 ตัวอักษร (รวมกรณีมีช่องว่างหัวท้าย) ถูกปฏิเสธ | BR-G8 · FR-11 | ข้างบน | 1) แก้ผลเป็น `OK` เหตุผล `too short` 2) แก้ซ้ำเหตุผล `   too short   ` 3) เปิด `/items/<id>` | 1–2) `override-error` มองเห็นและไม่ว่าง · แถวยัง `data-status="WARN"` 3) `override-history-empty` (ไม่มีประวัติ) | P1 | `e2e/override.spec.ts` |
| TC-G8-2 | G8 เหตุผล 10 ตัวอักษรถูกรับ · ป้ายเดิมและประวัติคงอยู่ | BR-G8 · FR-11 · FR-10 | ข้างบน | 1) แก้ผลเป็น `OK` เหตุผล `wrong cat!` 2) เปิด `/items/<id>` | 1) กล่องปิด · `data-status="OK"` · `data-original-status="WARN"` 2) `override-history-row` 1 แถว: จาก `WARN` เป็น `OK` · `reviewer1` · `wrong cat!` · เวลา UTC | P1 | `e2e/override.spec.ts` |
| TC-G8-3 | G8 เหตุผล 11 ตัวอักษร (อังกฤษและไทย) ถูกรับ | BR-G8 · FR-11 | ข้างบน + `staff1` ส่ง API `[[ORDER:90:120]] where is it` เพิ่ม รอจบ `OK` · จด `idWarn` (รายการ WARN) และ `idOk` (รายการ OK) ก่อนแก้ | 1) แถวของ `idWarn` แก้เป็น `OK` เหตุผล `wrong cat!!` 2) แถวของ `idOk` แก้เป็น `WARN` เหตุผล `หมวดผิดครับ` 3) เปิด `/items/<idOk>` | 1) แถว `idWarn`: `OK` / `data-original-status="WARN"` 2) แถว `idOk`: `WARN` / `data-original-status="OK"` 3) `override-history-row` 1 แถว เหตุผล `หมวดผิดครับ` ตรงตัว (เลือกด้วย `id` ไม่ใช้ลำดับแถว) | P1 | `e2e/override.spec.ts` |
| TC-G8-4 | G8 สิทธิ์และสถานะที่แก้ไม่ได้ | BR-G8 · BR-G12 · FR-11 · FR-21 | PRE · R · `staff1` ส่ง `poison` และ `[[ORDER:59:120]] where is it` รอจบ (`ERROR` · `WARN`) · จากนั้น **PAUSE** แล้ว `staff1` ส่ง `[[ORDER:90:120]] queued x` (ค้าง `QUEUED`) · เก็บกวาดด้วย `quiesce()` | 1) `staff1` เปิด `/results` 2) `staff1` `POST /api/items/<WARN>/override {"status":"OK","reason":"wrong cat!!"}` 3) `admin1` ทำแบบเดียวกัน 4) `reviewer1` override รายการ `QUEUED` 5) `reviewer1` override รายการ `ERROR` 6) `reviewer1` override `<WARN>` ด้วย `{"status":"ERROR",…}` | 1) ไม่มี `override-open` ในแถวใด 2) 403 3) 403 4) 409 5) 409 · แถวยัง `ERROR` 6) 400 · แถวยัง `WARN` · ไม่มีประวัติการแก้ใดถูกบันทึก | P1 | `e2e/override.spec.ts` |

### 4.8 รายงาน G9 · G10 · G11

เงื่อนไขก่อนของทุกแถว: PRE · R · `avoidMidnight()` · ส่งข้อมูลด้วย API ตามคอลัมน์เงื่อนไขก่อนแล้วรอจบ (ไม่หยุด Dispatcher · ส่งชุดถัดไปเมื่อ P ≤ 170) · ยืนยันทุกรายการวันเดียวกัน (ข้อ 1) · ล็อกอิน `reviewer1` เปิด `/report` (ค่าเริ่มต้น = วันนี้ Asia/Bangkok)

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-G9-1 | G9 อัตราปกติ 60.0 ไม่นับ INVALID · G10 เท่ากับเส้นไม่แดง | BR-G9 · BR-G10 · FR-12 | `staff1`: `OKLINE` × 3 · `WARNLINE` × 2 · `help` × 2 | เปิด `/report` อ่าน `report-row` | `report-date` = วันนี้ (Asia/Bangkok) · U1: `data-ok-rate="60.0"` · `data-alert="none"` · `data-total="7"` · `data-n-ok="3"` · `data-n-warn="2"` · `data-n-alert="0"` · `data-n-invalid="2"` · `data-n-error="0"` · U2: `data-ok-rate="NA"` · `data-alert="none"` · `data-total="0"` | P1 | `e2e/report.spec.ts` |
| TC-G9-2 | G9 ใช้สถานะหลังการแก้ผล | BR-G9 · BR-G10 · BR-G8 · FR-12 | เหมือน TC-G9-1 | 1) `/results` แก้แถว `ok 01` (เลือกด้วย `id`) จาก `OK` เป็น `WARN` เหตุผล `wrong cat!` 2) เปิด `/report` | U1 `data-n-ok="2"` · `data-n-warn="3"` · `data-total="7"` · `data-ok-rate="40.0"` · `data-alert="red"` | P1 | `e2e/report.spec.ts` |
| TC-G9-3 | G9 ปัดครึ่งขึ้น (6.25 → 6.3 · 66.67 → 66.7) แยกหน่วยงาน | BR-G9 · BR-G10 · FR-12 | `staff1`: `OKLINE` × 1 · `WARNLINE` × 15 · `staff2`: `OKLINE` × 2 · `ALERTLINE` × 1 | เปิด `/report` | U1 `data-ok-rate="6.3"` · `data-alert="red"` · `data-total="16"` · U2 `data-ok-rate="66.7"` · `data-alert="none"` · `data-n-alert="1"` · `data-total="3"` | P1 | `e2e/report.spec.ts` |
| TC-G10-1 | G10 ต่ำกว่าเส้น 59.9 แดง · สูงกว่าเส้น 60.1 ไม่แดง | BR-G10 · BR-G9 · FR-12 | `staff1`: `OKLINE` × 88 · `WARNLINE` × 59 (147 · 5 ชุด) · `staff2`: `OKLINE` × 89 · `WARNLINE` × 59 (148 · 5 ชุด) | เปิด `/report` | U1 `data-ok-rate="59.9"` · `data-alert="red"` · `data-total="147"` · U2 `data-ok-rate="60.1"` · `data-alert="none"` · `data-total="148"` | P1 | `e2e/report.spec.ts` |
| TC-G10-2 | G10 เทียบสีหลังปัด: 59.95 → `60.0` ต้องไม่แดง | BR-G10 · BR-G9 · FR-12 | `staff1`: `OKLINE` × 241 · `WARNLINE` × 161 (402 · 14 ชุด · เวลาจริง > 60 วินาที) | เปิด `/report` | U1 `data-ok-rate="60.0"` (241/402 = 59.950…) · `data-alert="none"` · `data-total="402"` | P2 | `e2e/report.spec.ts` |
| TC-G11-1 | G11 CSV คอลัมน์ถูกและตัวเลขตรง `report-row` · `NA` เมื่อมีแต่ INVALID/ERROR · `report-date` ถูกใช้จริง | BR-G11 · BR-G9 · FR-12 · FR-13 | `staff1`: ข้อมูล TC-G9-1 · `staff2`: `help` × 3 · `poison` × 1 | 1) อ่าน `report-row` ทั้ง 2 แถว 2) คลิก `report-export-csv` รับไฟล์ 3) เปลี่ยน `report-date` เป็นวันก่อนหน้า อ่าน `report-row` และคลิก `report-export-csv` 4) เปลี่ยนกลับเป็นวันนี้ | 1) U2 `data-total="4"` · `data-n-invalid="3"` · `data-n-error="1"` · `data-ok-rate="NA"` · `data-alert="none"` 2) ชื่อไฟล์ `report-<วันนี้>.csv` · บรรทัดแรก `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · `<วันนี้>,U1,7,3,2,0,2,0,60.0` · `<วันนี้>,U2,4,0,0,0,3,1,NA` · ทุกช่องเท่ากับ `data-*` ของ `report-row` หน่วยงานเดียวกัน · 1 แถวต่อหน่วยงาน 3) ทั้ง 2 แถว `data-total="0"` · `data-ok-rate="NA"` · `data-alert="none"` · ไฟล์ `report-<วันก่อน>.csv` มี `<วันก่อน>,U1,0,0,0,0,0,0,NA` และ `<วันก่อน>,U2,0,0,0,0,0,0,NA` 4) กลับเป็นค่าตามขั้น 1 | P1 | `e2e/report.spec.ts` |

### 4.9 สิทธิ์ G12

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-G12-1 | G12 ผู้ส่งงานเห็นเฉพาะหน่วยงานตัวเอง (รวม SSE) · ผู้ตรวจทานเห็นทุกหน่วยงาน | BR-G12 · FR-09 · FR-10 · FR-21 · FR-04 | PRE · R · `staff1` ส่ง `[[ORDER:90:120]] u1 only` · `staff2` ส่ง `[[ORDER:90:120]] u2 only` · รอจบ | 1) `staff2` เปิด `/results` 2) `staff2` `GET /api/items/<id ของ U1>` · `GET /api/items/<id ของ U1>/stream` (timeout 3 วินาที) และเปิด `/items/<id ของ U1>` 3) `staff1` เปิด `/results` 4) `reviewer1` เปิด `/results` | 1) 1 แถว `data-unit="U2"` · ไม่มีแถว `data-unit="U1"` 2) API 403 · stream 403 และ body ไม่มี `u1 only` หรือ event `snapshot` · หน้า 403 (ไม่แสดง `u1 only`) 3) 1 แถว `U1` 4) 2 แถว (`U1` และ `U2`) | P1 | `e2e/access.spec.ts` |
| TC-G12-2 | G12 ผู้ดูแลระบบดูได้เฉพาะ `/telemetry` และไม่เห็นข้อความลูกค้า | BR-G12 · FR-14 · FR-21 | PRE · R · `staff1` ส่ง `[[ORDER:90:120]] u1 only` · ล็อกอิน `admin1` | 1) เปิด `/submit` · `/results` · `/report` 2) `POST /api/batches {"lines":["helps"]}` · `GET /api/items` 3) เปิด `/telemetry` | 1) ทุกหน้าได้หน้า 403 (หรือถูกพากลับ `/login`) 2) 403 · 403 3) แสดง `telemetry-pending` · ข้อความ `u1 only` ไม่อยู่ในหน้า | P1 | `e2e/access.spec.ts` |
| TC-G12-3 | G12 ผู้ใช้ไม่ล็อกอิน · ผู้ส่งงาน · ผู้ตรวจทาน เข้าเกินสิทธิ์ไม่ได้ | BR-G12 · FR-21 | PRE · R | 1) ไม่ล็อกอิน: เปิด `/results` · `/submit` · `/report` · `/telemetry` · `GET /api/items` 2) `staff1`: เปิด `/telemetry` · `/report` · `GET /api/report` · `GET /api/telemetry` 3) `reviewer1`: เปิด `/submit` · `POST /api/batches` · เปิด `/telemetry` · `GET /api/telemetry` | 1) ทุกหน้าถูกพากลับ `/login` · API 401 2) หน้า 403 · API 403 · 403 3) `/submit` หน้า 403 · API 403 · `/telemetry` หน้า 403 (หรือ `/login`) · `GET /api/telemetry` 403 | P1 | `e2e/access.spec.ts` |

### 4.10 ระบบ · หน้าผล · Dashboard

| ID | ชื่อ | Req | เงื่อนไขก่อน | ขั้นตอน | ผลที่คาด | P | Automated-by |
|---|---|---|---|---|---|---|---|
| TC-SYS-1 | กระจายโหลด 2 upstream · request id และ upstream ของแต่ละรายการตรงกับ log · ชุด 30 จบใน 60 วินาที (V15) | FR-06 · FR-14 · FR-19 · NFR-06 | PRE · R · `staff1` · จดจำนวนบรรทัดของ `hw/app/logs/nginx_access.log` | 1) ส่ง UI 30 บรรทัด `[[ORDER:90:120]] lb 01–30` จับเวลา 2) รอจบ 3) `admin1` เปิด `/telemetry` 4) อ่านบรรทัดใหม่ของ `nginx_access.log` แยกช่องด้วย `\|` | 2) ครบ 30 แถวสถานะสุดท้ายภายใน **60 วินาที** · ทุกแถว `data-request-id` ตรง `^[0-9a-f]{32}$` และ **ไม่ซ้ำกัน 30 ค่า** · ที่อยู่สุดท้ายของ `data-upstream` ลงท้าย `:8001` หรือ `:8002` และมีทั้ง 2 แบบ 3) `upstream-row` 2 แถว (`:8001` · `:8002`) `data-state="up"` · `data-count` > 0 ทั้งคู่ · รวม = 30 · `telemetry-pending` = `0` 4) ทุก `data-request-id` พบเป็นช่องที่ 1 ของบรรทัดใหม่ 1 บรรทัดพอดี · ช่องที่ 3 (`$upstream_addr`) ของบรรทัดนั้น **เท่ากับ** `data-upstream` ดิบของแถวเดียวกัน (รวมกรณีหลายที่อยู่คั่น `, `) · ช่องที่ 6 = `200` · ทุกบรรทัดลงท้าย `hw-34b-cy2t4i` | P1 | `e2e/system.spec.ts` |
| TC-SYS-2 | Failover: หยุด `mock-ai-1` แล้ว 20 รายการไม่เป็น ERROR (V16) | NFR-10 · FR-14 · FR-06 | PRE · R · `staff1` | 1) `docker compose -p supporttriage34 stop mock-ai-1` 2) รอ 10 วินาที 3) ส่ง UI 20 บรรทัด `[[ORDER:90:120]] failover 01–20` รอจบ 4) `admin1` เปิด `/telemetry` 5) (`afterEach`) `docker compose -p supporttriage34 start mock-ai-1` รอ healthy | 3) 20 แถวสถานะสุดท้าย · ไม่มี `ERROR` · ที่อยู่สุดท้ายของ `data-upstream` ลงท้าย `:8001` ทุกแถว 4) แถว `:8002` `data-state="down"` · แถว `:8001` `data-state="up"` · `data-count` ≥ 20 | P1 | `e2e/system.spec.ts` |
| TC-SYS-3 | Health · test API ทั้ง 2 เส้นทางกับ key · key ของ NGINX · key ไม่หลุดไปเบราว์เซอร์ | FR-17 · FR-18 · FR-15 · NFR-07 · NFR-09 | PRE · R · `staff1` | 1) `GET /api/health` 2) `POST /api/test/reset` และ `POST /api/test/dispatcher {"paused":true}` แบบไม่มี header · header ผิด 3) ส่ง API `[[ORDER:90:120]] key check` รอจบ 4) `POST /api/test/dispatcher {"paused":true}` header ถูก แล้ว `{"paused":false}` · `POST /api/test/reset` header ถูก 5) `docker compose -p supporttriage34 exec -T web` เรียก `POST http://nginx:8080/v1/chat/completions` ไม่มี `Authorization` และ `Bearer wrong` 6) ค้น `mock-only-not-a-secret` ใน `/app/.next/static` และใน HTML ของ `/login` | 1) 200 `{"status":"ok"}` 2) ทั้ง 4 คำขอ 403 3) รายการจบ `OK` (key ผิดไม่ทำให้ Dispatcher หยุด) และยังอยู่ (key ผิดไม่ลบข้อมูล) 4) 200 · 200 · 200 และ `GET /api/items` ว่าง 5) 401 · 401 6) 0 ไฟล์ · ไม่พบ | P2 | `e2e/system.spec.ts` |
| TC-SYS-4 | FR-20 สลับโหมดด้วยค่าแวดล้อมโดยไม่แก้โค้ด · test API ปิดได้ 404 | FR-20 · FR-18 · FR-15 · FR-06 · BR-G2 | PRE · ไฟล์ fixture ใน 2 · `staff1` | ทุกเฟสสร้าง `web` ใหม่จาก image เดิมด้วย override แล้วรอ health 200 · ทำ R (เฟส a–c) · ล็อกอินใหม่ a) `env/gpu-stub.yml`: `AI_MODE=gpu` · `AI_BASE_URL=http://stub-ai:8090` · `AI_API_KEY=fr20-test-key` · `VAST_INSTANCE_ID=fr20-test` → อ่าน `build-stamp` · ส่ง API `where is my order` รอจบ · อ่าน `GET /_log` ของ stub · ส่ง API `L500` b) `env/bad-url.yml`: `AI_BASE_URL=http://nginx:9999` → ส่ง `[[ORDER:90:120]] where is it` รอจบ c) `env/bad-key.yml`: `AI_API_KEY=wrong-key` → ส่งบรรทัดเดิม รอจบ d) `env/testapi-off.yml`: `ENABLE_TEST_API=0` → `POST /api/test/reset` และ `POST /api/test/dispatcher` ด้วย header ถูก e) คืน `.env` เดิม (`up -d --force-recreate web` ไฟล์หลักไฟล์เดียว · `rm -sf stub-ai`) → R · ส่ง `[[ORDER:90:120]] where is it` | a) `build-stamp` มี `gpu` และ `fr20-test` · รายการจบ `OK` · log ของ stub มี `POST /v1/chat/completions` 1 ครั้ง `Authorization: Bearer fr20-test-key` และ `user` content = `where is my order` · `L500` (517 ตัวอักษรรวมส่วนนำ ซึ่งโหมด GPU ไม่ตัดส่วนนำ · DESIGN 7.1) → 400 `rule` = `G2` b) `ERROR` · `attempts` 3 · `error` ขึ้นต้น `connect` หรือ `http_5` c) `ERROR` · `attempts` 3 · `error` = `http_401` d) ทั้งสอง 404 e) `build-stamp` = `mock` · รายการ `OK` · `attempts` 1 · `data-upstream` ลงท้าย `:8001`/`:8002` | P2 | `e2e/mode-switch.spec.ts` |
| TC-UI-1 | หน้าผล 300 แถวไม่แบ่งหน้า ใหม่อยู่บน และตัวกรองสถานะ | FR-09 · FR-24 · NFR-12 | PRE · R · `staff1` ส่ง API 10 ชุด × 30 (`[[REFUND:90:120]] row BB-01–05` · `[[ORDER:59:120]] row BB-06–10` · `[[ORDER:90:120]] row BB-11–30` · BB = 01–10) ส่งชุดถัดไปเมื่อ P ≤ 170 · รอจบ | 1) เปิด `/results` 2) ใช้ตัวกรองสถานะ `ALERT` 3) `WARN` 4) ทั้งหมด | 1) `result-row` 300 แถวในหน้าเดียว (ไม่มีปุ่มแบ่งหน้า) · แถวแรกเป็นชุด BB = 10 2) มองเห็น 50 แถว ทุกแถว `ALERT` 3) 50 แถว `WARN` 4) 300 แถว · ค่าเริ่มต้นแสดงทั้งหมด | P2 | `e2e/results-page.spec.ts` |
| TC-DASH-1 | Live Training Dashboard แสดง 4 ช่องที่ 1280 × 720 | FR-23 | PRE-DASH | 1) เปิด `http://127.0.0.1:8770/` ด้วย viewport 1280 × 720 2) ตรวจ `#p-vast` · `#p-gpu` · `#p-train` · `#p-eval` และ `#clock` | HTTP 200 · ทั้ง 4 ช่องมองเห็นและ bounding box อยู่ภายใน 1280 × 720 (`document.scrollingElement.scrollHeight` ≤ 720) · `#clock` มีรูปแบบเวลา `HH:MM:SS` · `#offline` แสดงสถานะออฟไลน์ (ไม่มี agent) · ข้อความในหน้าไม่ตรงรูปแบบอีเมลหรือ key (`@` + โดเมน · `sk-` · `Bearer`) | P3 | `e2e/dashboard.spec.ts` |

### 4.11 สรุปจำนวน

| กลุ่ม | จำนวน | ขั้นต่ำข้อ 5 (★) |
|---|---|---|
| LOGIN | 1 | — |
| R1–R4 · G7 · SSE | 21 | 18 |
| G1 · G2 · G3 | 9 | — |
| G4 | 4 | — |
| G5 | 3 | — |
| G6 | 4 | — |
| G8 | 4 | — |
| G9 · G10 · G11 | 6 | — |
| G12 | 3 | — |
| SYS · UI · DASH | 6 | — |
| **รวม** | **61** | **18** |

P1 = 54 ข้อ · P2 = 6 ข้อ (TC-G2-4 · TC-G5-3 · TC-G10-2 · TC-SYS-3 · TC-SYS-4 · TC-UI-1) · P3 = 1 ข้อ (TC-DASH-1) · TC ที่ใช้เวลาจริงเกิน 60 วินาทีเป็น P2 ระดับ API ทั้งหมด (TC-G5-3 · TC-G10-2 · TC-SYS-4 · TC-UI-1) ยกเว้น TC-G10-1 ซึ่งเป็นค่าขอบ V13 จึงคง P1 พร้อม timeout 240 วินาที

## 5. Traceability Matrix

คอลัมน์ Req ในตาราง 4 และตารางนี้ตรงกันสองทิศทาง (ทุกคู่ FR/BR–TC ที่อยู่ในตารางนี้ปรากฏในคอลัมน์ Req ของ TC นั้น)

### 5.1 Functional Requirements

| FR | Test Case |
|---|---|
| FR-01 ล็อกอิน · ออกจากระบบ | TC-LOGIN-1 |
| FR-02 ส่งชุด · 201/400/429 | TC-G1-1 · TC-G1-2 · TC-G2-1 · TC-G2-4 · TC-G3-1 · TC-G3-2 · TC-G6-1 · TC-G6-2 · TC-G6-3 |
| FR-03 ปฏิเสธทั้งชุดไม่บันทึก | TC-G1-1 · TC-G2-2 · TC-G2-3 · TC-G2-4 · TC-G3-3 · TC-G6-2 |
| FR-04 Outbox `QUEUED` · ผูกหน่วยงาน | TC-G1-2 · TC-G12-1 |
| FR-05 Dispatcher หยิบตาม G4 · `data-seq` · `PROCESSING` | TC-G4-1 · TC-G4-2 · TC-G4-3 · TC-G4-4 · TC-G6-2 |
| FR-06 เรียก NGINX แบบสตรีม · บันทึก `X-Request-Id` `X-Upstream` · ลองซ้ำ | TC-SYS-1 · TC-SYS-2 · TC-SYS-4 · TC-G5-1 · TC-G5-3 · TC-SSE-1 |
| FR-07 แปลง `answer` | TC-R1-2 · TC-R4-4 · TC-SSE-1 · TC-G5-3 |
| FR-08 กติกา R1–R4 · G7 | TC-R1-1 – TC-R1-6 · TC-R2-1 – TC-R2-3 · TC-R3-1 – TC-R3-3 · TC-R4-1 – TC-R4-5 · TC-PRI-1 – TC-PRI-3 |
| FR-09 หน้า `/results` | TC-UI-1 · TC-G12-1 |
| FR-10 หน้ารายละเอียด · SSE · `data-ttft-ms` | TC-SSE-1 · TC-G8-2 · TC-G12-1 |
| FR-11 การแก้ผล | TC-G8-1 · TC-G8-2 · TC-G8-3 · TC-G8-4 |
| FR-12 รายงานรายวัน · `report-date` | TC-G9-1 · TC-G9-2 · TC-G9-3 · TC-G10-1 · TC-G10-2 · TC-G11-1 |
| FR-13 CSV | TC-G11-1 |
| FR-14 `/telemetry` | TC-SYS-1 · TC-SYS-2 · TC-G6-1 · TC-G6-2 · TC-G12-2 |
| FR-15 `build-stamp` | TC-LOGIN-1 · TC-SYS-3 · TC-SYS-4 |
| FR-16 ส่งใหม่รายการ ERROR | TC-G5-2 |
| FR-17 `/api/health` | TC-SYS-3 |
| FR-18 test API + `X-Test-Key` · ปิดแล้ว 404 | TC-SYS-3 · TC-SYS-4 (และทุก TC ใช้ R) |
| FR-19 mock ตอบตามส่วนนำ · `fail2` `poison` | TC-R1-2 · TC-LOGIN-1 · TC-G5-1 · TC-G5-2 · TC-SYS-1 |
| FR-20 สลับโหมดด้วย `.env` โดยไม่แก้โค้ด | TC-SYS-4 (สลับ `AI_MODE` · `AI_BASE_URL` · `AI_API_KEY` ด้วย image เดิม · ตรวจปลายทางที่ได้รับคำขอ key ที่ใช้ และ `build-stamp` · หลักฐานเครื่อง GPU จริงอยู่ในระยะ C) |
| FR-21 ไม่มีสิทธิ์ → `/login` หรือ 403 | TC-G12-1 · TC-G12-2 · TC-G12-3 · TC-G8-4 |
| FR-22 `BUG_MODE=0` ถูกทุกกติกา · `BUG_MODE=1` มีบั๊ก 3 ข้อ | ทุก TC ใน 4.2 – 4.6 รันด้วย PRE-D4 (ต้องผ่าน) และ PRE-D5 (นับกติกาที่จับได้แบบไม่ซ้ำ) |
| FR-23 Live Training Dashboard | TC-DASH-1 |
| FR-24 ตัวกรองสถานะบนหน้าผล | TC-UI-1 |

### 5.2 Business Rules

| BR | Test Case | จุดที่ทดสอบ |
|---|---|---|
| BR-G1 | TC-G1-1 · TC-G1-2 | 0 (UI และ `lines=[]`) · 29 · 30 · 31 |
| BR-G2 | TC-G2-1 · TC-G2-2 · TC-G2-3 · TC-G2-4 · TC-SYS-4 | 0 · 1 · 2 · 499 · 500 · 501 · ไทย/emoji 500 · 501 · ส่วนนำนับในโหมด GPU |
| BR-G3 | TC-G3-1 · TC-G3-2 · TC-G3-3 · TC-G6-2 · TC-G6-3 | 4 · 5 · 6 · 6 แบบปกติ · ด่วนเมื่อคิวเต็ม |
| BR-G4 | TC-G4-1 · TC-G4-2 · TC-G4-3 · TC-G4-4 | ด่วนติดกัน 3 · 4 · 5 (มีปกติรอ) · ไม่มีปกติรอ |
| BR-G5 | TC-G5-1 · TC-G5-2 · TC-G5-3 | ล้มเหลว 0 · 2 · 3 ครั้ง · HTTP 500 · สตรีมขาด · JSON ผิด · 58 / 62 วินาที |
| BR-G6 | TC-G6-1 · TC-G6-2 · TC-G6-3 · TC-G6-4 | P + n 199 · 200 · 201 · 208 · 209 · 230 · P รวม `PROCESSING` และข้ามหน่วยงาน · ด่วนเมื่อเต็ม |
| BR-G7 | TC-PRI-1 · TC-PRI-2 · TC-PRI-3 · TC-R4-5 | ALERT>WARN · INVALID>ALERT · WARN+WARN · INVALID>WARN |
| BR-G8 | TC-G8-1 · TC-G8-2 · TC-G8-3 · TC-G8-4 · TC-G9-2 | เหตุผล 9 · 10 · 11 · ตัดช่องว่าง · ไทย · สิทธิ์ · สถานะ |
| BR-G9 | TC-G9-1 · TC-G9-2 · TC-G9-3 · TC-G10-1 · TC-G10-2 · TC-G11-1 | 60.0 · หลังแก้ · 6.3 · 66.7 · 59.95 → 60.0 · NA |
| BR-G10 | TC-G9-1 · TC-G9-2 · TC-G9-3 · TC-G10-1 · TC-G10-2 | 59.9 · 60.0 (ตรง) · 60.0 (หลังปัดจาก 59.95) · 60.1 · NA ไม่แดง |
| BR-G11 | TC-G11-1 | หัวคอลัมน์ · ตัวเลขตรง `report-row` · NA · วันที่ที่เลือก |
| BR-G12 | TC-G12-1 · TC-G12-2 · TC-G12-3 · TC-G8-4 · TC-G5-2 · TC-LOGIN-1 | ครบทุกเซลล์ของตารางสิทธิ์ รวม `reviewer1` → `/telemetry` และ SSE ข้ามหน่วยงาน |
| BR-R1 | TC-R1-1 – TC-R1-6 · TC-PRI-1 | 74 · 75 · 76 · REFUND · CANCEL · PAYMENT |
| BR-R2 | TC-R2-1 · TC-R2-2 · TC-R2-3 · TC-PRI-3 | 59 · 60 · 61 |
| BR-R3 | TC-R3-1 · TC-R3-2 · TC-R3-3 · TC-PRI-1 · TC-PRI-3 | 19 · 20 · 21 |
| BR-R4 | TC-R4-1 – TC-R4-5 · TC-PRI-2 · TC-PRI-3 · TC-G2-1 | L 1 · 2 · 4 · 5 · 6 · หมวดนอกรายการ · ช่องว่างหัวท้าย |

**FR หรือ BR ที่ไม่มี Test Case: ไม่มี** (24/24 FR · 16/16 BR)

### 5.3 NFR ที่ทดสอบได้ในโหมดจำลอง (ข้อมูลเพิ่มเติม)

| NFR | Test Case |
|---|---|
| NFR-01 TTFT | TC-SSE-1 (ข้อมูลประกอบเท่านั้น · p95 วัดในระยะ C) |
| NFR-06 ชุด 30 จบใน 60 วินาที | TC-SYS-1 |
| NFR-07 health ภายใน 600 วินาที | Entry criteria + TC-SYS-3 |
| NFR-09 key | TC-SYS-3 · TC-SYS-4 |
| NFR-10 Failover โหมดจำลอง | TC-SYS-2 |
| NFR-12 300 แถว | TC-UI-1 |

## 6. ความครอบคลุมค่าขอบ (3 จุดต่อเส้น)

| กติกา | เส้น | ต่ำกว่า | เท่ากับ | สูงกว่า | ซ้ำในกลุ่มอื่น |
|---|---|---|---|---|---|
| R1 | `conf_pct` 75 (เรื่องเงิน) | TC-R1-1 (74 REFUND) · TC-R1-6 (74 CANCEL · PAYMENT) | TC-R1-2 · TC-R1-4 · TC-R1-5 | TC-R1-3 | TC-PRI-1 (90) |
| R2 | `conf_pct` 60 (หมวดอื่น) | TC-R2-1 | TC-R2-2 | TC-R2-3 | TC-PRI-3 (59) |
| R3 | `reply_len` 20 | TC-R3-1 · TC-PRI-1 · TC-PRI-3 | TC-R3-2 | TC-R3-3 | — |
| R4 | L 5 | TC-R4-1 · TC-R4-5 (`   help   `) · TC-PRI-2 · TC-G2-1 (L 1 · 2) | TC-R4-2 · TC-R4-5 (`  helps `) | TC-R4-3 | TC-R4-4 (หมวด) |
| G1 | 30 รายการ | TC-G1-2 (29) | TC-G1-2 (30) | TC-G1-1 (31) | TC-G1-1 (0) |
| G2 | 500 ตัวอักษร | TC-G2-1 (499) | TC-G2-1 · TC-G2-4 (500) | TC-G2-2 · TC-G2-4 (501) | TC-G2-3 (0) · TC-G2-1 (1 · 2) |
| G3 | 5 รายการด่วน | TC-G3-1 (4) | TC-G3-2 (5) | TC-G3-3 (6) | TC-G6-2 · TC-G6-3 |
| G4 | ด่วนติดกัน 4 | TC-G4-3 (3) | TC-G4-4 · TC-G4-1 (4 → ปกติ) | TC-G4-1 · TC-G4-4 (ด่วนที่ 5 ต้องรอ) | TC-G4-2 (ไม่มีปกติรอ) |
| G5 | 3 ครั้ง | TC-G5-1 (สำเร็จครั้งที่ 1 · 3) | TC-G5-1 · TC-G5-3 (ล้ม 3 → ERROR) | TC-G5-1 · TC-G5-3 (ไม่มีครั้งที่ 4) | TC-G5-2 (ส่งใหม่) |
| G5 (เวลา) | 60 วินาที | TC-G5-3 (58 วินาที → สำเร็จ) | — (ดูหมายเหตุ) | TC-G5-3 (62 วินาที → timeout) | — |
| G6 | P + n 200 | TC-G6-1 (199) | TC-G6-1 (200) | TC-G6-2 · TC-G6-4 (201) | TC-G6-4 (208 · 209 · 230) · TC-G6-2 (`PROCESSING` + ข้ามหน่วยงาน) |
| G8 | เหตุผล 10 | TC-G8-1 (9) | TC-G8-2 (10) | TC-G8-3 (11) | — |
| G10 | 60.0 | TC-G10-1 (59.9) · TC-G9-2 (40.0) · TC-G9-3 (6.3) | TC-G9-1 (60.0) · TC-G10-2 (59.95 → 60.0) | TC-G10-1 (60.1) · TC-G9-3 (66.7) | — |

หมายเหตุ G5 (เวลา): ทดสอบที่ 58 และ 62 วินาทีแทน 59,999 / 60,000 / 60,001 ms เพราะความคลาดเคลื่อนของเครือข่ายและตัวจับเวลาใน container มากกว่า 1 ms จึงทำซ้ำผลที่ระดับมิลลิวินาทีไม่ได้ (ดู PLAN-REVIEW RV-5)

## 7. Entry และ Exit Criteria

### 7.1 Entry criteria
1. ถือล็อก `.stack-lock` ได้ และไม่มี container ของโครงการ `supporttriage34` ค้าง
2. `docker compose -p supporttriage34 up -d --build` แล้ว `GET /api/health` = 200 `{"status":"ok"}` ภายใน **600 วินาที**
3. ผ่าน PRE-D4 (รอบ D4) หรือ PRE-D5 (รอบ D5) ข้อ 2 รวมการตรวจ `BUG_MODE` ที่ใช้จริงใน container
4. `POST /api/test/reset` = 200 และล็อกอินได้ครบ 4 บัญชี
5. `mock-ai-0` และ `mock-ai-1` สถานะ healthy · ไฟล์ fixture ใน `hw/test/e2e/fixtures/` ครบ

### 7.2 Exit criteria (ตัวเลข · รอบ D4 ด้วย PRE-D4)
1. Test Case P1 ผ่าน **100%** (54/54) — รวม Test Case ขั้นต่ำข้อ 5 ทั้ง **18/18**
2. Test Case ทั้งหมดผ่าน **≥ 95%** (≥ 58 จาก 61) และทุกข้อที่ไม่ผ่านถูกจัดเป็น เว็บผิด / แผนผิด / สคริปต์ผิด ใน `TEST-REPORT.md`
3. ข้อบกพร่องระดับสูง (กติกา R1–R4 หรือ G1–G12 ให้ผลผิด) ที่ยังเปิดอยู่ = **0**
4. ทุก P1 ผ่าน **3 รอบติดกัน** (flaky = 0)
5. GIF ครบ **61/61** ไฟล์ใน `hw/evidence/gif/` · แต่ละไฟล์ ≤ **3 MB** · ≤ **20 วินาที** · **10 fps** · กว้าง **960 px** · รวม ≤ **80 MB**
6. Traceability: FR **24/24** และ BR **16/16** มี Test Case ≥ 1 ข้อ
7. รอบ D5 (PRE-D5): ชุดทดสอบเดียวกันไม่ผ่านอย่างน้อย **3 กติกาที่ต่างกัน** ในกลุ่ม R1–R4 · G3–G6 (นับแบบไม่ซ้ำ · เป้าจับได้ 3/3)

### 7.3 Suspension / Resumption
- หยุดรันเมื่อ health ไม่ตอบ 200 เกิน 60 วินาที หรือ reset ไม่ได้ 200 · กลับมารันเมื่อ entry criteria ครบอีกครั้ง
- ถ้า TC-G5-3 หรือ TC-SYS-4 ล้มกลางทาง ต้องคืน `web` เป็น `.env` เดิมและตรวจ `build-stamp` = `mock` ก่อนรัน TC ถัดไป

## 8. ความเสี่ยง

| ความเสี่ยง | ผลกระทบ | วิธีลด |
|---|---|---|
| จังหวะของ Dispatcher (8 slot) ทำให้ลำดับหรือสถานะกลางทางไม่แน่นอน | TC-G4 · TC-SSE-1 flaky | PAUSE ก่อนส่ง และ RESUME หลังเตรียมพร้อม · ตรวจ `data-seq` แทนเวลา · รอด้วย poll ไม่ใช้ `sleep` |
| งานค้างหรือคำขอที่กำลังส่งจาก TC ก่อนหน้าปนสถิติ upstream / log | TC-SYS-1 ผิด | `quiesce()` ใน `afterEach` (ข้อ 1) · TC-SYS-1 อ่านเฉพาะบรรทัด log ใหม่และจับคู่ด้วย request id |
| IP ของ upstream เปลี่ยนระหว่างรอบ (OBS-2) และ `X-Upstream` มีหลายที่อยู่ | TC-SYS-1/2 ล้มเหลวผิด | ตรวจพอร์ตท้ายของที่อยู่สุดท้าย · เทียบค่าดิบกับ log |
| `poison` ทำให้ upstream ขึ้น `down` (OBS-3) | TC-SYS-1 ตรวจ `up` ผิด | ไม่มี `poison` ใน TC-SYS-1 · ทุก TC เริ่มด้วย R (ล้าง `upstream_stats`) |
| `mock-ai-1` หรือ `web` ไม่ถูกคืนหลัง TC-SYS-2 / TC-G5-3 / TC-SYS-4 | TC ถัดไปพังต่อเนื่อง | `afterEach` คืนค่าและรอ healthy · รัน 3 TC นี้เป็นไฟล์ท้ายสุด · ตรวจ `build-stamp` = `mock` ก่อน TC ถัดไป |
| TC-G6-2 ต้องทำขั้นตอนภายในช่วงที่ `LONG` ยังสตรีม (~20 วินาที) | P ลดลงก่อนตรวจ | เติมคิวผ่าน API (< 3 วินาที) · ตรวจ 8 แถว `PROCESSING` ก่อนส่งทุกครั้ง · ถ้าเกิน 15 วินาทีให้เริ่ม TC ใหม่ 1 ครั้ง |
| ข้อความไทย/emoji ถูกแปลงโดย shell (CH-6) | TC-G2-4 · TC-G8-3 ผลผิด | สร้างข้อความใน Node (UTF-8) เท่านั้น |
| TC-G10-1 · TC-G10-2 · TC-UI-1 ต้องสร้าง 300–400 รายการ (60–90 วินาที) และถูก G6 ปฏิเสธถ้าส่งเร็วเกิน | หมดเวลา · 429 | ส่งชุดถัดไปเมื่อ P ≤ 170 · timeout ตามข้อ 2 · สร้างข้อมูลก่อนเริ่มอัดภาพ |
| ข้อมูลรายงานคร่อมเที่ยงคืนเวลาไทย | ตัวเลขรายงานผิด | `avoidMidnight()` และตรวจวันของทุกรายการ (ข้อ 1) |
| TC-G5-3 รวม timeout 3 ครั้ง ≈ 3 × 60 + 1.5 วินาที | ช้า | เป็น P2 ระดับ API · timeout 480 วินาที · GIF แสดงเฉพาะช่วงสำคัญแบบเร่ง |
| fixture `stub-ai` ไม่ตรง contract ของ DESIGN 6.2 | ผลผิดจากสคริปต์ ไม่ใช่เว็บ | ตรวจ stub ด้วยกรณี `stub-ok` ในชุดเดียวกัน (ต้องได้ `OK`) ก่อนสรุปผลข้ออื่น |
| พอร์ต 3430 ใช้ร่วมกับอีกแทร็ก | stack ชนกัน | ถือล็อกก่อน `up` ปล่อยหลัง `down` · `-p supporttriage34` ทุกคำสั่ง |
| บั๊กที่ฝังอาจอยู่ในฝั่งเบราว์เซอร์หรือฝั่ง API อย่างเดียว | จับไม่ได้ถ้าตรวจด้านเดียว | G1–G3 · G6 ตรวจทั้ง `submit-error` บนหน้าเว็บและรหัส HTTP ของ API |
| GIF รวมเกินเพดาน | หักคะแนนรูปแบบ | ตามแผน GIF ข้อ 9 · ตรวจอัตโนมัติหลังแปลง |
| ตัวกรองสถานะ (FR-24) ไม่มีในเว็บ (OBS-1) | TC-UI-1 ไม่ผ่าน | เป็นผลที่คาดว่าจะเป็น "เว็บผิด" · ไม่ใช่ P1 จึงไม่กระทบ exit criteria ข้อ 1 |

## 9. แผน GIF

| เรื่อง | วิธี |
|---|---|
| ปลายทาง | `hw/evidence/gif/TC-<ID>.gif` (เช่น `TC-R1-1.gif` · `TC-SSE-1.gif`) ตามโจทย์กลางและโจทย์ข้อ 5 หัวข้อ 10 |
| รูปแบบคงที่ | **10 fps** · กว้าง **960 px** ทุกไฟล์ (ไม่ลด fps เพื่อลดขนาด) |
| การอัด | Playwright `video: 'on'` (960 × 540) ต่อ page · ข้อมูลจำนวนมาก (G6 · G10 · UI-1) สร้างผ่าน API ใน context ที่ไม่อัด · TC ที่มีหลาย session (เช่น LOGIN-1 · G12 · G6-1 · G8-4) ได้ video หลายไฟล์ → รวมเป็นไฟล์เดียวตามลำดับเวลาด้วย `concat` |
| ช่วงภาพที่ต้องเก็บ | (แก้ใน D4) ไม่ตัดภาพทิ้ง: ต่อวิดีโอทุกไฟล์ของ TC ตามลำดับด้วย `concat` แล้วถ้ารวมเกิน 19.5 วินาทีเร่งทั้งไฟล์ด้วย `setpts` ให้เหลือ ≤ 19.5 วินาที (ตาม brief D4 "speed up rather than cut away") · ข้อมูลจำนวนมากสร้างผ่าน API ก่อนเปิดหน้า จึงไม่กินเวลาภาพ · ทุก TC ค้างภาพผลสุดท้าย ≥ 0.8 วินาที |
| ฉากหลักของ TC ยาว | TC-SYS-2: หยุด `mock-ai-1` (ข้อความบนหน้า HTML ชั่วคราว) → ส่ง 20 → ตาราง 20 แถว → `/telemetry` `down` · TC-G5-3: ส่ง 5 บรรทัด → แถวจบ (เร่ง) → ตาราง `attempts` / `error` · TC-SYS-4: `build-stamp` `gpu` + log ของ stub → ERROR `connect` → ERROR `http_401` → 404 → `build-stamp` `mock` · TC-G10-2 / TC-UI-1: เฉพาะหน้าผลหลังสร้างข้อมูล |
| การแปลง | `ffmpeg -i v1.webm [-i v2.webm …] -filter_complex "concat…,setpts=F*PTS,fps=10,scale=960:-2,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=bayer" hw/evidence/gif/TC-<ID>.gif` · สคริปต์ `hw/test/e2e/tools/make-gifs.mjs` |
| ขนาด | เป้าเฉลี่ย ≤ **1.2 MB** ต่อไฟล์ (61 × 1.2 ≈ 73 MB ≤ 80 MB) · เพดาน 3 MB · ตัวแปลงเริ่ม `max_colors=64` แล้วลด 48 → 32 → 24 → 16 จนไฟล์ ≤ 1.5 MB |
| TC ที่ตรวจ API อย่างเดียวบางขั้น | (TC-G6-4 · TC-SYS-3 · TC-SYS-4 · TC-G5-3 · ส่วน API ของ G12) แสดงผล HTTP บนหน้า HTML ชั่วคราวที่สคริปต์สร้าง (`page.setContent`) ให้เห็นรหัส header และ body ในภาพ |
| เนื้อหาในภาพ | เห็นขั้นตอนสำคัญและผลที่ตรวจ · `build-stamp` อย่างน้อย 1 เฟรม · ไม่มีรหัสผ่านหรือ key (ช่องรหัสผ่านเป็น `type=password` · TC-SYS-4 แสดง `Authorization` ของ stub เป็น `Bearer fr20-***`) |
| การตรวจหลังแปลง | `ffprobe` ทุกไฟล์: ความยาว ≤ 20 วินาที · `r_frame_rate` = 10/1 · width = 960 · ขนาด ≤ 3 MB · รวมทั้งโฟลเดอร์ ≤ 80 MB → เขียนตารางผลลง `TEST-REPORT.md` · ไม่ผ่านให้แปลงใหม่ |

## 10. ไฟล์สคริปต์ (`hw/test/e2e/specs/` · helper ใน `hw/test/e2e/helpers/`)

| ไฟล์ | Test Case |
|---|---|
| `helpers/api.ts` · `helpers/fixtures.ts` · `helpers/global-setup.ts` · `helpers/global-teardown.ts` | reset · pause/resume · `quiesce()` · `avoidMidnight()` · login (API/UI) · ส่ง API · รอจบ · อ่าน `telemetry-pending` · เติมคิว · context เพิ่มต่อผู้ใช้พร้อมวิดีโอ (`openAs`) · ตรวจ PRE-D4/D5 และคืน stack |
| `helpers/compose.ts` | เปลี่ยน/คืนค่าแวดล้อมของ `web` · stop/start `mock-ai-1` · อ่าน `nginx_access.log` |
| `fixtures/stub-ai.mjs` · `fixtures/compose.stub.yml` · `fixtures/env/*.yml` | upstream ทดสอบและ override ของ TC-G5-3 · TC-SYS-4 |
| `access.spec.ts` | TC-LOGIN-1 · TC-G12-1 · TC-G12-2 · TC-G12-3 |
| `rules.spec.ts` | TC-R1-1 – TC-R1-6 · TC-R2-1 – TC-R2-3 · TC-R3-1 – TC-R3-3 · TC-R4-1 – TC-R4-5 · TC-PRI-1 – TC-PRI-3 |
| `sse.spec.ts` | TC-SSE-1 |
| `submit-validation.spec.ts` | TC-G1-1 · TC-G1-2 · TC-G2-1 – TC-G2-4 · TC-G3-1 – TC-G3-3 |
| `dispatcher-order.spec.ts` | TC-G4-1 – TC-G4-4 |
| `retry.spec.ts` | TC-G5-1 · TC-G5-2 |
| `capacity.spec.ts` | TC-G6-1 – TC-G6-4 |
| `override.spec.ts` | TC-G8-1 – TC-G8-4 |
| `report.spec.ts` | TC-G9-1 – TC-G9-3 · TC-G10-1 · TC-G10-2 · TC-G11-1 |
| `results-page.spec.ts` | TC-UI-1 |
| `dashboard.spec.ts` | TC-DASH-1 |
| `system.spec.ts` | TC-SYS-1 · TC-SYS-3 · TC-SYS-2 (ข้อท้าย) |
| `retry-stub.spec.ts` · `mode-switch.spec.ts` | TC-G5-3 · TC-SYS-4 (รันท้ายสุด) |
