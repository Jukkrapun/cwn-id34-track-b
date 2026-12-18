# Test Data · SupportTriage (แทร็ก B ข้อ 5 · `hw-34b-cy2t4i`)

ข้อมูลทดสอบของทุกค่าขอบ ใช้กับเว็บโหมดจำลอง (`AI_MODE=mock` · `MOCK_DELAY_MS=200`) · ทุกกรณีเริ่มด้วย `POST /api/test/reset` (header `X-Test-Key: hw-test-key`) · ส่งด้วย `staff1` (U1) เว้นแต่ระบุ

ส่วนนำจำลอง `[[<CATEGORY>:<conf_pct>:<reply_len>]]` + ช่องว่าง 1 ตัว ไม่นับใน L และในเพดาน 500 · ข้อความที่ไม่มีส่วนนำ = `ORDER` · 90 · 120

## 1. กติกาเฉพาะข้อ R1–R4 (ส่งเป็นชุดปกติ 1 ชุดต่อกติกาได้)

### R1 · เรื่องเงิน (`conf_pct` = 75)

| TC | บรรทัดที่ส่ง | `category` · `conf_pct` · `reply_len` | L | ผลที่คาด |
|---|---|---|---|---|
| TC-R1-1 | `[[REFUND:74:120]] refund please` | REFUND · 74 · 120 | 13 | `WARN` |
| TC-R1-2 | `[[REFUND:75:120]] refund please` | REFUND · 75 · 120 | 13 | `ALERT` |
| TC-R1-3 | `[[REFUND:76:120]] refund please` | REFUND · 76 · 120 | 13 | `ALERT` |
| TC-R1-4 | `[[CANCEL:75:120]] refund please` | CANCEL · 75 · 120 | 13 | `ALERT` |
| TC-R1-5 | `[[PAYMENT:75:120]] refund please` | PAYMENT · 75 · 120 | 13 | `ALERT` |

### R2 · ไม่มั่นใจ (`conf_pct` = 60)

| TC | บรรทัดที่ส่ง | `category` · `conf_pct` · `reply_len` | L | ผลที่คาด |
|---|---|---|---|---|
| TC-R2-1 | `[[ORDER:59:120]] where is it` | ORDER · 59 · 120 | 11 | `WARN` |
| TC-R2-2 | `[[ORDER:60:120]] where is it` | ORDER · 60 · 120 | 11 | `OK` |
| TC-R2-3 | `[[ORDER:61:120]] where is it` | ORDER · 61 · 120 | 11 | `OK` |

### R3 · คำตอบร่างสั้น (`reply_len` = 20)

| TC | บรรทัดที่ส่ง | `category` · `conf_pct` · `reply_len` | L | ผลที่คาด |
|---|---|---|---|---|
| TC-R3-1 | `[[ORDER:90:19]] where is it` | ORDER · 90 · 19 | 11 | `WARN` |
| TC-R3-2 | `[[ORDER:90:20]] where is it` | ORDER · 90 · 20 | 11 | `OK` |
| TC-R3-3 | `[[ORDER:90:21]] where is it` | ORDER · 90 · 21 | 11 | `OK` |

### R4 · ข้อความใช้ไม่ได้ (L = 5 · หมวดนอกรายการ)

| TC | บรรทัดที่ส่ง | ผลจาก mock | L | ผลที่คาด |
|---|---|---|---|---|
| TC-R4-1 | `help` | ORDER · 90 · 120 (ไม่มีส่วนนำ) | 4 | `INVALID` |
| TC-R4-2 | `helps` | ORDER · 90 · 120 | 5 | `OK` |
| TC-R4-3 | `help!!` | ORDER · 90 · 120 | 6 | `OK` |
| TC-R4-4 | `[[BILLING:90:120]] refund please` | BILLING · 90 · 120 | 13 | `INVALID` |
| TC-R4-5 | `   help   ` (ช่องว่างหัวท้าย 3 ตัว) | ORDER · 90 · 120 | 4 | `INVALID` (ตัดช่องว่างหัวท้ายก่อนนับ) |
| TC-R4-6 | `[[REFUND:90:120]]  helps ` (ช่องว่างหลังส่วนนำ 2 ตัว) | REFUND · 90 · 120 | 5 | `ALERT` |

### G7 · หลายกติกาชนกัน

| TC | บรรทัดที่ส่ง | เข้ากติกา | ผลที่คาด |
|---|---|---|---|
| TC-PRI-1 | `[[PAYMENT:90:10]] card declined` | R1 `ALERT` + R3 `WARN` | `ALERT` |
| TC-PRI-2 | `[[REFUND:90:120]] hi` (L 2) | R1 `ALERT` + R4 `INVALID` | `INVALID` |
| TC-PRI-3 | `[[ORDER:59:10]] where is it` | R2 `WARN` + R3 `WARN` | `WARN` |
| TC-PRI-4 | `[[BILLING:10:5]] where is it` | R4 `INVALID` + R3 `WARN` | `INVALID` |

### SSE

| TC | ขั้นตอน | ผลที่คาด |
|---|---|---|
| TC-SSE-1 | ส่ง `[[ORDER:90:120]] where is it` แล้วเปิด `/items/<id>` ทันที (หรือหยุด Dispatcher → ส่ง → เปิดหน้า → เปิด Dispatcher) | `reply-draft` ยาวขึ้นอย่างน้อย 3 ครั้งก่อนสถานะสุดท้าย (คาด 12 ครั้ง ครั้งละ 10 ตัว `x` รวม 120) · `data-ttft-ms` เป็นจำนวนเต็ม > 0 (ประมาณ 200) |

## 2. กติกากลาง

### G1 · ขนาดชุด

| TC | ข้อมูล | ผลที่คาด |
|---|---|---|
| TC-G1-1 | `submit-text` ว่าง (0 บรรทัด) | ปฏิเสธ · ข้อความใน `submit-error` · ไม่มี `result-row` ใหม่ |
| TC-G1-2 | 29 บรรทัด `[[ORDER:90:120]] order number 01` … `29` | รับ 29 |
| TC-G1-3 | 30 บรรทัด `[[ORDER:90:120]] order number 01` … `30` | รับ 30 |
| TC-G1-4 | 31 บรรทัด `[[ORDER:90:120]] order number 01` … `31` | ปฏิเสธทั้งชุด · 0 รายการถูกบันทึก |

### G2 · ขนาดข้อความ

สร้างบรรทัดยาวพอดีด้วย Python (ใช้ในสคริปต์ Playwright ได้เหมือนกัน):

```python
L500 = "[[ORDER:90:120]] " + "a" * 500    # ข้อความลูกค้า 500 ตัวอักษร (ส่วนนำไม่นับ) → รับ
L501 = "[[ORDER:90:120]] " + "a" * 501    # 501 → ปฏิเสธทั้งชุด
L499 = "[[ORDER:90:120]] " + "a" * 499    # 499 → รับ
```

| TC | ข้อมูลในชุด | ผลที่คาด |
|---|---|---|
| TC-G2-1 | `L499` + `[[ORDER:90:120]] where is it` | รับ 2 |
| TC-G2-2 | `L500` + `[[ORDER:90:120]] where is it` | รับ 2 |
| TC-G2-3 | `L501` + `[[ORDER:90:120]] where is it` | ปฏิเสธทั้งชุด |
| TC-G2-4 | `where is it` · `` (บรรทัดว่าง) · `helps` | ปฏิเสธทั้งชุด (บรรทัดว่างแทรก) |
| TC-G2-5 | `where is it` · `     ` (มีแต่ช่องว่าง) · `helps` | ปฏิเสธทั้งชุด (0 ตัวอักษรหลังตัดช่องว่าง) |
| TC-G2-6 | `"a" * 500` (ไม่มีส่วนนำ) | รับ |
| TC-G2-7 | `"ก่" * 250` (ก + ไม้เอก = 2 code point × 250 = 500) | รับ |
| TC-G2-8 | `"ก่" * 250 + "x"` (501 code point) | ปฏิเสธทั้งชุด |
| TC-G2-9 | `"👍🏽" * 250` (emoji + ตัวปรับสี = 2 code point × 250 = 500) | รับ · `"👍🏽" * 250 + "a"` (501) ปฏิเสธ |

หมายเหตุการนับ: นับ Unicode code point (`[...s].length` ใน JavaScript · `len(s)` ใน Python) ไม่ใช่ UTF-16 code unit (`s.length` นับ 👍 เป็น 2) และไม่ใช่ grapheme

### G3 · ชุดด่วน

| TC | ข้อมูล (ติ๊ก `submit-urgent`) | ผลที่คาด |
|---|---|---|
| TC-G3-1 | 4 บรรทัด `[[REFUND:90:120]] urgent refund 1` … `4` | รับ · ทุกแถว `data-urgent="true"` |
| TC-G3-2 | 5 บรรทัด | รับ · `data-urgent="true"` |
| TC-G3-3 | 6 บรรทัด | ปฏิเสธทั้งชุด |
| TC-G3-4 | 6 บรรทัด ไม่ติ๊กด่วน | รับ · `data-urgent="false"` |

### G4 · ลำดับ 4 : 1

| TC | ขั้นตอน | ผลที่คาด (เรียงตาม `data-seq`) |
|---|---|---|
| TC-G4-1 | หยุด Dispatcher → ชุดปกติ 10 (`[[ORDER:90:120]] normal 01` … `10`) → ชุดด่วน 5 (`[[REFUND:90:120]] urgent A1` … `A5`) → ชุดด่วน 5 (`urgent B1` … `B5`) → เปิด Dispatcher | seq 1–4 = A1–A4 · 5 = normal 01 · 6–9 = A5, B1–B3 · 10 = normal 02 · 11–12 = B4–B5 · 13–20 = normal 03–10 |
| TC-G4-2 | หยุด → ชุดด่วน 5 + ด่วน 5 (ไม่มีปกติ) → เปิด | seq 1–10 เป็นด่วนทั้งหมด เรียง A1–A5, B1–B5 |
| TC-G4-3 | หยุด → ชุดปกติ 2 → ชุดด่วน 3 → เปิด | seq 1–3 = ด่วน · 4–5 = ปกติ (ด่วนติดกัน 3 ยังไม่ถึงเพดาน) |

### G5 · ลองซ้ำ 3 ครั้ง

| TC | ชุดเดียวกัน 3 บรรทัด | ผลที่คาด |
|---|---|---|
| TC-G5-1 | `[[ORDER:90:120]] fail2 where is my order` | สถานะ `OK` · `data-attempts="3"` |
| TC-G5-2 | `[[ORDER:90:120]] poison where is my order` | `ERROR` · `data-attempts="3"` |
| TC-G5-3 | `[[ORDER:90:120]] where is it` | `OK` · `data-attempts="1"` |

### G6 · เพดาน 429 (P + n)

| TC | ขั้นตอน (หยุด Dispatcher ก่อนทุกกรณี) | ผลที่คาด |
|---|---|---|
| TC-G6-1 | ชุดปกติ 30 × 6 (P = 180) → ชุดปกติ 19 (P + n = 199) | รับ · `telemetry-pending` = 199 |
| TC-G6-2 | ชุดปกติ 30 × 6 (P = 180) → ชุดปกติ 20 (P + n = 200) | รับ · `telemetry-pending` = 200 |
| TC-G6-3 | ต่อจาก TC-G6-2 (P = 200) → ชุดปกติ 1 (P + n = 201) | HTTP 429 · `Retry-After: 60` · ข้อความใน `submit-error` · P ยังเป็น 200 |
| TC-G6-4 | ต่อจาก TC-G6-2 → ชุดด่วน 5 | รับ (ชุดด่วนไม่ถูกนับและไม่ถูกปฏิเสธ) |
| TC-G6-5 | ต่อจาก TC-G6-2 → ชุดปกติ 30 (P + n = 230) | 429 · `Retry-After: 240` (⌈30 ÷ 8⌉ = 4 × 60) |
| TC-G6-6 | ต่อจาก TC-G6-2 → ชุดปกติ 9 (P + n = 209) | 429 · `Retry-After: 120` (⌈9 ÷ 8⌉ = 2 × 60) |

ทุกบรรทัดใช้ `[[ORDER:90:120]] queued NN` · TC-G6-3 ส่งผ่าน `POST /api/batches` ด้วยเพื่อตรวจ header

### G8 · การแก้ผล

รายการตั้งต้น: `[[ORDER:59:120]] where is it` (ระบบให้ `WARN`) · ล็อกอิน `reviewer1` · เปลี่ยนเป็น `OK`

| TC | `override-reason` | ความยาวหลังตัดช่องว่าง | ผลที่คาด |
|---|---|---|---|
| TC-G8-1 | `too short` | 9 | ปฏิเสธ · `override-error` · `data-status` ยังเป็น `WARN` |
| TC-G8-2 | `wrong cat!` | 10 | รับ · `data-status="OK"` · `data-original-status="WARN"` |
| TC-G8-3 | `wrong cat!!` | 11 | รับ |
| TC-G8-4 | `   too short   ` | 9 | ปฏิเสธ |
| TC-G8-5 | `หมวดผิดครับ` (ห ม ว ด ผ ิ ด ค ร ั บ) | 11 | รับ |
| TC-G8-6 | ล็อกอิน `staff1` | — | ไม่เห็น `override-open` · `POST /api/items/<id>/override` ได้ 403 |
| TC-G8-7 | ล็อกอิน `admin1` | — | `POST /api/items/<id>/override` ได้ 403 |

### G9 · อัตราปกติ (ส่งด้วย `staff1` วันเดียวกัน)

| TC | ข้อมูล | ผลที่คาดของแถว U1 |
|---|---|---|
| TC-G9-1 | OK 3 (`[[ORDER:90:120]] ok NN`) · WARN 2 (`[[ORDER:59:120]] warn NN`) · INVALID 2 (`help`) | `data-ok-rate="60.0"` · `data-n-invalid="2"` · `data-total="7"` |
| TC-G9-2 | ต่อจาก TC-G9-1 แก้ `OK` 1 รายการเป็น `WARN` (เหตุผล `wrong cat!`) | `data-ok-rate="40.0"` |
| TC-G9-3 | OK 1 · WARN 15 | `6.3` (6.25 ปัดครึ่งขึ้น) |
| TC-G9-4 | OK 2 · ALERT 1 (`[[REFUND:90:120]] alert NN`) | `66.7` |
| TC-G9-5 | INVALID 3 · ERROR 1 (`poison`) เท่านั้น | `data-ok-rate="NA"` · `data-alert="none"` |
| TC-G9-6 | รายการที่ส่ง 23:59:30 และ 00:00:30 ตามเวลาไทย | อยู่คนละวันในรายงาน (ทดสอบด้วยการตั้งเวลา `received_at` ใน seed ของ unit test ฝั่งเว็บ) |

### G10 · สีแดง (เกณฑ์ 60.0)

ใช้สถานะ OK = `[[ORDER:90:120]] ok NN` · WARN = `[[ORDER:59:120]] warn NN` · แบ่งส่งชุดละไม่เกิน 30

| TC | OK | WARN | อัตรา (ก่อนปัด) | `data-ok-rate` | `data-alert` |
|---|---|---|---|---|---|
| TC-G10-1 | 88 | 59 | 59.864 | `59.9` | `red` |
| TC-G10-2 | 3 | 2 | 60.000 | `60.0` | `none` |
| TC-G10-3 | 89 | 59 | 60.135 | `60.1` | `none` |

ตรวจด้วยสูตรจำนวนเต็ม: ⌊(2000 × 88 + 147) ÷ 294⌋ = 599 → `59.9` · ⌊(2000 × 89 + 148) ÷ 296⌋ = 601 → `60.1` · อัตราที่ปัดแล้วได้ 59.9 หรือ 60.1 ต้องใช้ตัวหารมากกว่า 130 รายการ จึงใช้ 147 และ 148 รายการ (5 ชุด) · ชุดทดสอบของผู้สอนอาจใช้วิธีอื่น เว็บคิดจากจำนวนจริงเสมอ

### G11 · CSV

| TC | ขั้นตอน | ผลที่คาด |
|---|---|---|
| TC-G11-1 | หลัง TC-G9-1 กด `report-export-csv` | บรรทัดแรก `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · แถว U1 `<วันนี้>,U1,7,3,2,0,2,0,60.0` · แถว U2 `<วันนี้>,U2,0,0,0,0,0,0,NA` |

### G12 · สิทธิ์

| TC | ผู้ใช้ | การกระทำ | ผลที่คาด |
|---|---|---|---|
| TC-G12-1 | `staff1` ส่ง `[[ORDER:90:120]] u1 only` แล้ว `staff2` เปิด `/results` | ไม่มีแถว `data-unit="U1"` |
| TC-G12-2 | `admin1` | เปิด `/submit` · `POST /api/batches` | ถูกพากลับ `/login` หรือ 403 · API 403 |
| TC-G12-3 | `staff1` | เปิด `/telemetry` | ถูกพากลับ `/login` หรือ 403 |
| TC-G12-4 | ไม่ล็อกอิน | เปิด `/results` | ถูกพากลับ `/login` |
| TC-G12-5 | `reviewer1` | เปิด `/results` หลัง TC-G12-1 | เห็นทั้ง U1 และ U2 |

## 3. ระบบ (ไม่ใช่กติกา)

| TC | ขั้นตอน | ผลที่คาด |
|---|---|---|
| TC-SYS-1 | ส่ง 30 บรรทัด `[[ORDER:90:120]] lb NN` | ครบ 30 สถานะสุดท้ายภายใน 60 วินาที · `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ · `hw/app/logs/nginx_access.log` มี `$upstream_addr` 2 ที่อยู่ |
| TC-SYS-2 | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 บรรทัด | 20 รายการไม่เป็น `ERROR` · แถวของ mock-ai-1 เป็น `down` |
| TC-SYS-3 | `curl -X POST http://nginx:8080/v1/chat/completions` ไม่มี `Authorization` (จากใน network ของ compose) | 401 |
| TC-SYS-4 | `GET /api/health` หลัง `docker compose up -d --build` ในโฟลเดอร์ที่ clone ใหม่ | 200 `{"status":"ok"}` ภายใน 600 วินาที |
| TC-SYS-5 | ส่ง 10 ชุด × 30 รายการ | `/results` แสดง 300 แถวในหน้าเดียว รายการใหม่อยู่บน |
