# Test Report · SupportTriage (แทร็ก B ข้อ 5 · `hw-34b-cy2t4i`)

ขั้น D4 · รัน Playwright ทุก Test Case ของ [TEST-PLAN.md](TEST-PLAN.md) (61 ข้อ) พร้อม GIF 1 ไฟล์ต่อ 1 Test Case
ฉบับสุดท้าย 19 ธันวาคม 2026 · หลัง session หลักแก้ FR-24 (ตัวกรองสถานะบน `/results`) แล้วรันนับผลเพิ่ม 2 รอบ

## 1. การรัน

| เรื่อง | ค่า |
|---|---|
| รอบที่นับผล | **รอบ 1** 18 ธ.ค. 2026 17:28:40–17:40:44 น. (commit `e317afd` · ก่อนแก้ FR-24) · **รอบ 2** 19 ธ.ค. 2026 09:13:08–09:24:49 น. · **รอบ 3** 09:24:49–09:37:15 น. (commit `d60f99f` · หลังแก้ FR-24) · เวลา Asia/Bangkok |
| เครื่อง | Windows 11 Pro · Docker Engine 27.5.1 · Docker Compose 2.32.4-desktop.1 · Node.js 24.22.1 · `@playwright/test` 1.66.1 · Chromium 161.0.8219.4 (playwright chromium v1260) · ffmpeg/ffprobe N-128532 |
| เว็บ | stack จาก `.env.example` · `docker compose -p supporttriage34 up -d --build` (รอบ 2–3 build `web` ใหม่ที่มี `results-filter`) · global setup ตรวจใน container ก่อนรันทุกรอบ: `BUG_MODE=0` · `AI_MODE=mock` · `MOCK_DELAY_MS=200` |
| ตั้งค่า Playwright | workers 1 · **retries 0** · viewport และ video 960 × 540 · reporter `list` + `json` → `hw/test/evidence/results-d4.json` + `junit` → `hw/test/evidence/junit-d4.xml` (ไฟล์ปัจจุบันเป็นผลของรอบ 3) |
| ไฟล์ทดสอบ | `hw/test/e2e/specs/*.spec.ts` (14 ไฟล์) · helper `hw/test/e2e/helpers/` · fixture `hw/test/e2e/fixtures/` (stub upstream และ override ของ `web` สำหรับ TC-G5-3 · TC-SYS-4) · ตัวแปลง GIF `hw/test/e2e/tools/make-gifs.mjs` |
| การล็อกพอร์ต 3430 | รอบ 1 + D5: ถือ `.stack-lock` 18 ธ.ค. 17:11–17:50 น. · รอบ 2–3: 19 ธ.ค. 09:10–09:37 น. · ปล่อยทันทีหลังรอบสุดท้าย |

### คำสั่งรันซ้ำ

```powershell
# ถือล็อก final-homework/.stack-lock ก่อน
cd hw/app; Copy-Item .env.example .env; docker compose -p supporttriage34 up -d --build
cd ../test/e2e; npm install; npx playwright install chromium
npx playwright test                      # ผลอยู่ที่ hw/test/evidence/results-d4.json และ junit-d4.xml
node tools/make-gifs.mjs                 # GIF → hw/evidence/gif/TC-<id>.gif พร้อมตารางตรวจ ffprobe
cd ../../app; docker compose -p supporttriage34 down; Remove-Item .env   # แล้วปล่อยล็อก
```

## 2. สรุปผล

| รอบ | P1 (54) | P2 (6) | P3 (1) | รวมผ่าน | ไม่ผ่าน | ข้าม | เวลา |
|---|---|---|---|---|---|---|---|
| 1 (18 ธ.ค. · ก่อนแก้ FR-24) | 54 | 5 | 1 | 60/61 | 1 (TC-UI-1 · เว็บผิด FR-24) | 0 | 12.1 นาที |
| 2 (19 ธ.ค.) | 54 | 6 | 1 | **61/61** | 0 | 0 | 11.7 นาที |
| 3 (19 ธ.ค. · ผลใน `results-d4.json`) | 54 | 6 | 1 | **61/61** | 0 | 0 | 12.4 นาที |

Test Case ขั้นต่ำของโจทย์ข้อ 5 (★ 18 ข้อ) ผ่านครบทั้ง 3 รอบ · ทุกรอบไม่มี flaky และไม่มีการ retry

## 3. ผลรายข้อ (รอบ 3)

| ID | ชื่อ (ตาม test title) | P | ผล | เวลา (วินาที) | GIF | ขนาด GIF (MB) | ความยาว GIF (วินาที) |
|---|---|---|---|---|---|---|---|
| TC-LOGIN-1 | four accounts log in · wrong password rejected · no-prefix line is OK | P1 | ผ่าน | 4.4 | `hw/evidence/gif/TC-LOGIN-1.gif` | 0.83 | 4.4 |
| TC-R1-1 | R1 money below line 74 → WARN | P1 | ผ่าน | 6.3 | `hw/evidence/gif/TC-R1-1.gif` | 0.55 | 5.1 |
| TC-R1-2 | R1 at line 75 → ALERT and answer conversion | P1 | ผ่าน | 5.1 | `hw/evidence/gif/TC-R1-2.gif` | 0.84 | 5.3 |
| TC-R1-3 | R1 above line 76 → ALERT | P1 | ผ่าน | 5.9 | `hw/evidence/gif/TC-R1-3.gif` | 0.59 | 4.7 |
| TC-R1-4 | R1 CANCEL at 75 → ALERT | P1 | ผ่าน | 4.9 | `hw/evidence/gif/TC-R1-4.gif` | 0.62 | 4.8 |
| TC-R1-5 | R1 PAYMENT at 75 → ALERT | P1 | ผ่าน | 4.5 | `hw/evidence/gif/TC-R1-5.gif` | 0.57 | 4.5 |
| TC-R1-6 | R1 CANCEL 74 and PAYMENT 74 → WARN | P1 | ผ่าน | 4.4 | `hw/evidence/gif/TC-R1-6.gif` | 0.73 | 4.5 |
| TC-R2-1 | R2 other category below line 59 → WARN | P1 | ผ่าน | 3.9 | `hw/evidence/gif/TC-R2-1.gif` | 0.63 | 4.2 |
| TC-R2-2 | R2 at line 60 → OK | P1 | ผ่าน | 3.9 | `hw/evidence/gif/TC-R2-2.gif` | 0.63 | 4.2 |
| TC-R2-3 | R2 above line 61 → OK | P1 | ผ่าน | 4.3 | `hw/evidence/gif/TC-R2-3.gif` | 0.55 | 4.4 |
| TC-R3-1 | R3 reply below line 19 → WARN | P1 | ผ่าน | 4.2 | `hw/evidence/gif/TC-R3-1.gif` | 0.53 | 3.3 |
| TC-R3-2 | R3 reply at line 20 → OK | P1 | ผ่าน | 4.0 | `hw/evidence/gif/TC-R3-2.gif` | 0.63 | 4.3 |
| TC-R3-3 | R3 reply above line 21 → OK | P1 | ผ่าน | 3.0 | `hw/evidence/gif/TC-R3-3.gif` | 0.55 | 3.2 |
| TC-R4-1 | R4 L=4 help → INVALID | P1 | ผ่าน | 3.9 | `hw/evidence/gif/TC-R4-1.gif` | 0.64 | 4.3 |
| TC-R4-2 | R4 L=5 helps → OK | P1 | ผ่าน | 4.0 | `hw/evidence/gif/TC-R4-2.gif` | 0.62 | 4.3 |
| TC-R4-3 | R4 L=6 help!! → OK | P1 | ผ่าน | 4.0 | `hw/evidence/gif/TC-R4-3.gif` | 0.56 | 4.3 |
| TC-R4-4 | R4 category outside the 11 → INVALID | P1 | ผ่าน | 5.5 | `hw/evidence/gif/TC-R4-4.gif` | 0.88 | 6.2 |
| TC-R4-5 | R4 trims spaces and ignores prefix in L | P1 | ผ่าน | 4.1 | `hw/evidence/gif/TC-R4-5.gif` | 0.76 | 4.3 |
| TC-PRI-1 | G7 R1+R3 → ALERT | P1 | ผ่าน | 3.6 | `hw/evidence/gif/TC-PRI-1.gif` | 0.57 | 3.2 |
| TC-PRI-2 | G7 R1+R4 → INVALID | P1 | ผ่าน | 5.8 | `hw/evidence/gif/TC-PRI-2.gif` | 0.54 | 4.8 |
| TC-PRI-3 | G7 R2+R3 → WARN and R4+R3 → INVALID | P1 | ผ่าน | 3.0 | `hw/evidence/gif/TC-PRI-3.gif` | 0.71 | 3.3 |
| TC-SSE-1 | reply-draft streams chunk by chunk with data-ttft-ms | P1 | ผ่าน | 4.5 | `hw/evidence/gif/TC-SSE-1.gif` | 0.55 | 3.8 |
| TC-G1-1 | G1 empty batch (0) and 31 items are rejected | P1 | ผ่าน | 1.3 | `hw/evidence/gif/TC-G1-1.gif` | 0.40 | 1.4 |
| TC-G1-2 | G1 29 and 30 items are accepted | P1 | ผ่าน | 1.9 | `hw/evidence/gif/TC-G1-2.gif` | 0.58 | 1.4 |
| TC-G2-1 | G2 lengths 1 · 2 · 499 · 500 are accepted (prefix not counted) | P1 | ผ่าน | 4.2 | `hw/evidence/gif/TC-G2-1.gif` | 1.03 | 4.4 |
| TC-G2-2 | G2 501 characters reject the whole batch | P1 | ผ่าน | 1.2 | `hw/evidence/gif/TC-G2-2.gif` | 0.44 | 1.2 |
| TC-G2-3 | G2 zero-length lines rejected · trailing newline ignored | P1 | ผ่าน | 2.7 | `hw/evidence/gif/TC-G2-3.gif` | 0.44 | 1.7 |
| TC-G2-4 | G2 counts Unicode code points (Thai · emoji) | P2 | ผ่าน | 2.9 | `hw/evidence/gif/TC-G2-4.gif` | 0.60 | 1.6 |
| TC-G3-1 | G3 urgent batch of 4 is accepted | P1 | ผ่าน | 2.1 | `hw/evidence/gif/TC-G3-1.gif` | 0.55 | 1.5 |
| TC-G3-2 | G3 urgent batch of 5 is accepted | P1 | ผ่าน | 2.1 | `hw/evidence/gif/TC-G3-2.gif` | 0.51 | 1.4 |
| TC-G3-3 | G3 urgent batch of 6 rejected · same 6 as normal accepted | P1 | ผ่าน | 2.3 | `hw/evidence/gif/TC-G3-3.gif` | 0.52 | 1.6 |
| TC-G4-1 | G4 no more than 4 urgent in a row while normal waits (V9) | P1 | ผ่าน | 7.7 | `hw/evidence/gif/TC-G4-1.gif` | 1.01 | 8.4 |
| TC-G4-2 | G4 no normal waiting → urgent unlimited in a row | P1 | ผ่าน | 5.9 | `hw/evidence/gif/TC-G4-2.gif` | 0.79 | 6.5 |
| TC-G4-3 | G4 three urgent in a row (below line) | P1 | ผ่าน | 4.4 | `hw/evidence/gif/TC-G4-3.gif` | 0.60 | 5 |
| TC-G4-4 | G4 exactly four urgent then fifth waits for one normal | P1 | ผ่าน | 4.3 | `hw/evidence/gif/TC-G4-4.gif` | 0.78 | 4.9 |
| TC-G5-1 | G5 V10 mix in one batch: fail2 → OK/3 · poison → ERROR/3 · plain → OK/1 | P1 | ผ่าน | 13.6 | `hw/evidence/gif/TC-G5-1.gif` | 1.33 | 13.5 |
| TC-G5-2 | resubmit urgent ERROR item keeps urgent flag · new batch · own unit only | P1 | ผ่าน | 7.5 | `hw/evidence/gif/TC-G5-2.gif` | 1.01 | 7.9 |
| TC-G5-3 | G5 stream broken · bad JSON · 58 s OK · 62 s timeout via stub upstream | P2 | ผ่าน | 196.2 | `hw/evidence/gif/TC-G5-3.gif` | 1.38 | 19.5 |
| TC-G6-1 | G6 P+n = 199 and 200 are accepted | P1 | ผ่าน | 2.5 | `hw/evidence/gif/TC-G6-1.gif` | 0.55 | 3.2 |
| TC-G6-2 | G6 P=200 counting PROCESSING and both units → 429 Retry-After 60 · urgent accepted | P1 | ผ่าน | 21.5 | `hw/evidence/gif/TC-G6-2.gif` | 0.41 | 3.4 |
| TC-G6-3 | G6 urgent batch accepted when queue is full (QUEUED only) and not counted | P1 | ผ่าน | 2.2 | `hw/evidence/gif/TC-G6-3.gif` | 0.49 | 1.7 |
| TC-G6-4 | G6 Retry-After formula at rounding edges (201 · 208 · 209 · 230) | P1 | ผ่าน | 2.6 | `hw/evidence/gif/TC-G6-4.gif` | 0.15 | 2 |
| TC-G8-1 | G8 reason of 9 characters (also with outer spaces) is rejected | P1 | ผ่าน | 4.0 | `hw/evidence/gif/TC-G8-1.gif` | 0.49 | 3.4 |
| TC-G8-2 | G8 reason of 10 characters accepted · original label and history kept | P1 | ผ่าน | 3.6 | `hw/evidence/gif/TC-G8-2.gif` | 0.38 | 3.1 |
| TC-G8-3 | G8 reason of 11 characters (English and Thai) accepted | P1 | ผ่าน | 5.4 | `hw/evidence/gif/TC-G8-3.gif` | 0.42 | 4.9 |
| TC-G8-4 | G8 roles and non-overridable statuses | P1 | ผ่าน | 4.5 | `hw/evidence/gif/TC-G8-4.gif` | 0.25 | 3.9 |
| TC-G9-1 | G9 rate 60.0 excludes INVALID · G10 equal is not red | P1 | ผ่าน | 3.8 | `hw/evidence/gif/TC-G9-1.gif` | 0.27 | 3 |
| TC-G9-2 | G9 uses status after override | P1 | ผ่าน | 3.9 | `hw/evidence/gif/TC-G9-2.gif` | 0.34 | 3.2 |
| TC-G9-3 | G9 round half up per unit (6.25 → 6.3 · 66.67 → 66.7) | P1 | ผ่าน | 7.0 | `hw/evidence/gif/TC-G9-3.gif` | 0.23 | 6.3 |
| TC-G10-1 | G10 59.9 is red · 60.1 is not red | P1 | ผ่าน | 56.5 | `hw/evidence/gif/TC-G10-1.gif` | 0.15 | 19.5 |
| TC-G10-2 | G10 colour after rounding: 59.95 → 60.0 not red | P2 | ผ่าน | 80.3 | `hw/evidence/gif/TC-G10-2.gif` | 0.14 | 19.5 |
| TC-G11-1 | G11 CSV columns and values match report-row · NA · selected date used | P1 | ผ่าน | 7.4 | `hw/evidence/gif/TC-G11-1.gif` | 0.40 | 6.6 |
| TC-G12-1 | G12 submitter sees own unit only (incl. SSE) · reviewer sees all | P1 | ผ่าน | 4.5 | `hw/evidence/gif/TC-G12-1.gif` | 0.89 | 6.4 |
| TC-G12-2 | G12 admin sees only /telemetry and no customer text | P1 | ผ่าน | 2.6 | `hw/evidence/gif/TC-G12-2.gif` | 0.24 | 1.6 |
| TC-G12-3 | G12 anonymous · submitter · reviewer cannot exceed their rights | P1 | ผ่าน | 2.8 | `hw/evidence/gif/TC-G12-3.gif` | 0.28 | 2 |
| TC-SYS-1 | two upstreams share load · request id and upstream match nginx log · 30 items within 60 s | P1 | ผ่าน | 10.2 | `hw/evidence/gif/TC-SYS-1.gif` | 1.42 | 13.3 |
| TC-SYS-2 | failover: mock-ai-1 stopped → 20 items, none ERROR (V16) | P1 | ผ่าน | 27.0 | `hw/evidence/gif/TC-SYS-2.gif` | 1.18 | 19.5 |
| TC-SYS-3 | health · both test APIs need the key · NGINX key · key not in browser bundle | P2 | ผ่าน | 5.3 | `hw/evidence/gif/TC-SYS-3.gif` | 0.14 | 4.6 |
| TC-SYS-4 | FR-20 switch AI_MODE · AI_BASE_URL · AI_API_KEY by env · test API off gives 404 | P2 | ผ่าน | 55.4 | `hw/evidence/gif/TC-SYS-4.gif` | 1.01 | 19.5 |
| TC-UI-1 | results page shows 300 rows newest first and filters by status | P2 | ผ่าน | 61.5 | `hw/evidence/gif/TC-UI-1.gif` | 0.28 | 19.5 |
| TC-DASH-1 | Live Training Dashboard shows 4 panels at 1280×720 | P3 | ผ่าน | 3.1 | `hw/evidence/gif/TC-DASH-1.gif` | 0.20 | 3.5 |

### 3.1 ข้อที่ไม่ผ่าน

รอบ 3: **ไม่มี** (ผ่านทุกข้อ)

ประวัติข้อที่เคยไม่ผ่าน:

| ID | รอบ | การจัดประเภท | เหตุผล | การปิด |
|---|---|---|---|---|
| TC-UI-1 | 1 | **เว็บผิด** (FR-24 · ลำดับ Could) | `/results` แสดง 300 แถวในหน้าเดียวและใหม่อยู่บนถูกต้อง แต่ไม่มีตัวกรองสถานะ (`ALERT` · `WARN` · ทั้งหมด) · assertion `FR-24 status filter control on /results` ไม่พบ element (ตรงกับ OBS-1 ใน [EXPLORATION.md](EXPLORATION.md)) | session หลักแก้เว็บ: `hw/app/web/components/ResultsTable.tsx` เพิ่ม `<select data-testid="results-filter">` (ทั้งหมด `ALL` ค่าเริ่มต้น · `ALERT` · `WARN` · แถวที่ไม่ตรงไม่ถูก render) และ DESIGN.md 9.4 · ผู้ทดสอบไม่ได้แก้เว็บ · รอบ 2 และ 3 ผ่าน: ค่าเริ่มต้น `ALL` แสดง 300 แถว · `ALERT` 50 แถวและทุกแถวที่เห็น `data-status="ALERT"` · `WARN` 50 แถว · กลับ `ALL` 300 แถว |

## 4. การแก้ระหว่าง D4

### 4.1 สคริปต์ผิด (รอบทดลองแรก 18 ธ.ค. 17:12 น. · 55 ผ่าน 6 ไม่ผ่าน → แก้แล้วรันทั้งชุดใหม่เป็นรอบ 1)

| TC | อาการ | สาเหตุ | การแก้ |
|---|---|---|---|
| TC-G1-2 · TC-G6-1 | `expect(getByTestId('submit-error')).toBeEmpty()` หา element ไม่พบ | เว็บไม่ render `submit-error` เมื่อไม่มีข้อผิดพลาด สคริปต์คาดว่ามี element ว่าง | เพิ่ม helper `expectNoSubmitError()` = ไม่มี element หรือ element ว่าง |
| TC-SYS-2 | หมดเวลา 120 วินาที | หลัง `showCard()` (ใช้ `page.setContent` ที่ URL เดิม `/submit`) `uiSubmit()` คิดว่าอยู่หน้า `/submit` แล้วจึงไม่ไปหน้าส่งงาน | `uiSubmit()` · `uiSubmitRaw()` ไปหน้า `/submit` เมื่อไม่พบ `submit-text` ในหน้า |
| TC-G5-3 | `page.goto('/results')` ได้ `net::ERR_ABORTED` | ไปหน้าใหม่ขณะที่การ redirect หลังล็อกอินยังไม่จบ | ใช้ helper `uiLogin()` ที่รอ URL ออกจาก `/login` ก่อน |
| TC-DASH-1 | `AssertionError: assert(!this.paused)` จาก Node หลัง assertion ผ่านแล้ว | ใช้ `fetch` ของ Node ตรวจ HTTP 200 โดยไม่อ่าน body | ตรวจด้วย `page.request.get()` และอ่าน body · health check ใน `helpers/compose.ts` อ่าน body ด้วย |

ก่อนรันกับเว็บ แก้ fixture `stub-ai.mjs` 1 จุด (ทดสอบเองบนเครื่อง): event `close` ของ request ใน Node 24 เกิดทันทีหลังอ่าน body ทำให้ stub ยกเลิกสตรีมเอง → ฟังเฉพาะ `close` ของ response

### 4.2 การแก้สคริปต์ก่อนรอบ 2–3 (ไม่ลดเงื่อนไขการตรวจ)

| TC | การแก้ | เหตุผล |
|---|---|---|
| TC-UI-1 | ใช้ `getByTestId('results-filter')` แทน locator กว้าง · ตรวจค่าเริ่มต้น `ALL` · ตรวจว่าแถวที่เห็นทุกแถวมีสถานะตรงตัวกรอง · กลับเป็น `ALL` ด้วยค่า `ALL` | เว็บมี `data-testid` ของตัวกรองแล้ว (DESIGN 9.4) · assertion เข้มขึ้น |
| TC-SSE-1 | เลื่อน `reply-draft` มากลางจอ (`scrollIntoView({ block: 'center' })`) ก่อน RESUME และค้างภาพท้าย 1.5 วินาที | ที่ viewport 960 × 540 กล่องคำตอบร่างอยู่ใต้ขอบจอ GIF รอบ 1 จึงไม่เห็นตัวอักษรเพิ่ม · GIF ใหม่เห็น `x` เพิ่มทีละ 10 ตัวจนครบ 120 พร้อม TTFT 204 ms |

### 4.3 แผนผิด / ปรับแผน

| เรื่อง | การแก้ใน [TEST-PLAN.md](TEST-PLAN.md) |
|---|---|
| ขนาดวิดีโอ | แผนเดิม 1280 × 720 → 960 × 540 (viewport และ video) ตาม brief D4 · §2 · §9 |
| วิธีทำ GIF | แผนเดิมใช้ `mark()` + `trim` + `concat` → ต่อวิดีโอทุกไฟล์ของ TC แล้วเร่งทั้งไฟล์ด้วย `setpts` เมื่อเกิน 19.5 วินาที (ไม่ตัดภาพทิ้ง) ตาม brief · เป้าเฉลี่ย 1.2 MB · §9 |
| ชื่อไฟล์ | สคริปต์อยู่ใน `hw/test/e2e/specs/` · helper เพิ่ม `fixtures.ts` · `global-setup.ts` · `global-teardown.ts` · ตัวแปลงชื่อ `make-gifs.mjs` · §10 |

ไม่มี Test Case ใดที่ผลที่คาดในแผนผิด

### 4.4 ข้อจำกัดของหลักฐานที่ทราบ

- **TC-SYS-4:** การ์ดสรุป 5 เฟสในภาพท้าย GIF แสดงสั้นหลังเร่ง 2.8 เท่า · ผลของทุกเฟสอยู่ใน assertion และ `results-d4.json`
- GIF ของ TC ที่สร้างข้อมูลผ่าน API ก่อนเปิดหน้า (TC-G10-1 · TC-G10-2 · TC-UI-1) มีช่วงต้นเป็นหน้าว่างระหว่างสร้างข้อมูล (ถูกเร่ง) ก่อนถึงหน้ารายงาน/หน้าผล

## 5. ตรวจ Exit Criteria (TEST-PLAN §7.2)

| # | เกณฑ์ | ผล | สถานะ |
|---|---|---|---|
| 1 | P1 ผ่าน 100% (54/54) · ขั้นต่ำข้อ 5 18/18 | 54/54 · 18/18 (ทั้ง 3 รอบ) | **ผ่านเกณฑ์** |
| 2 | ทั้งหมดผ่าน ≥ 95% (≥ 58/61) · ข้อไม่ผ่านจัดประเภทครบ | รอบ 3: 61/61 = 100% · รอบ 1: 60/61 = 98.4% (TC-UI-1 จัดเป็นเว็บผิด ปิดแล้ว) | **ผ่านเกณฑ์** |
| 3 | ข้อบกพร่องระดับสูง (R1–R4 · G1–G12 ผิด) ที่ยังเปิด = 0 | 0 · ข้อบกพร่อง FR-24 (ไม่ใช่กติกา) ปิดแล้วในรอบ 2–3 | **ผ่านเกณฑ์** |
| 4 | P1 ผ่าน 3 รอบติดกัน (flaky = 0) | รอบ 1 · 2 · 3 ติดกัน P1 ผ่าน 54/54 · 54/54 · 54/54 (162/162) · retries 0 · flaky 0 · รอบ 2–3 ผ่านครบ 61/61 ทุกข้อ | **ผ่านเกณฑ์** |
| 5 | GIF 61/61 · ≤ 3 MB · ≤ 20 วินาที · 10 fps · 960 px · รวม ≤ 80 MB | 61/61 จากรอบ 3 · ใหญ่สุด 1.42 MB · ยาวสุด 19.5 วินาที · ทุกไฟล์ 10/1 fps · 960 px · รวม 36.38 MB | **ผ่านเกณฑ์** |
| 6 | FR 24/24 · BR 16/16 มี TC | 24/24 · 16/16 | **ผ่านเกณฑ์** |
| 7 | D5 จับได้ ≥ 3 กติกาที่ต่างกัน | 3 กติกา (R1 · R4 · G6) · ดู [BUG-HUNT.md](BUG-HUNT.md) | **ผ่านเกณฑ์** |

## 6. สรุป GIF (สร้างจากรอบ 3)

| เรื่อง | ค่า |
|---|---|
| จำนวน | 61 ไฟล์ใน `hw/evidence/gif/` (1 ไฟล์ต่อ 1 TC) |
| ขนาดรวม | **36.38 MB** (เพดาน 80 MB) · เฉลี่ย 0.60 MB |
| ใหญ่สุด | `TC-SYS-1.gif` 1.42 MB (32 สี · 13.3 วินาที) |
| ยาวสุด | 19.5 วินาที (TC-G5-3 เร่ง 10.2 เท่าจาก 199 วินาที · TC-G10-1 · TC-G10-2 · TC-SYS-2 · TC-SYS-4 · TC-UI-1 เร่งด้วย `setpts`) |
| รูปแบบ | 10 fps · กว้าง 960 px · palette 64 สี (ลดเป็น 32 / 24 / 16 สีใน TC-G5-1 · TC-SYS-1 · TC-SYS-2 · TC-SYS-4 · TC-G5-3 เพื่อให้ ≤ 1.5 MB) · ตรวจทุกไฟล์ด้วย `ffprobe` |
| ข้อมูลลับ | ไม่มีรหัสผ่านหรือ key ในภาพ (ช่องรหัสผ่านเป็น `type=password` · TC-SYS-4 แสดง key ของ stub เป็น `Bearer fr20-***`) |
