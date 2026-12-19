# DATA-CARD · SupportTriage (`hw-34b-cy2t4i`)

## ที่มา

| เรื่อง | ค่า |
|---|---|
| Dataset | [`bitext/Bitext-customer-support-llm-chatbot-training-dataset`](https://huggingface.co/datasets/bitext/Bitext-customer-support-llm-chatbot-training-dataset) · split `train` |
| revision | `430d1a89bd93bd1fa23c16f29dd53e73f0087443` |
| จำนวนแถวทั้ง split | 26,872 |
| คอลัมน์ที่ใช้ | `instruction` → ข้อความลูกค้า · `category` · `intent` · `response` → `reply` (ตัดเหลือ ≤ 300 ตัวอักษรแรก) |
| สัญญาอนุญาต | **CDLA-Sharing-1.0** (Community Data License Agreement – Sharing 1.0 · ระบุใน metadata `license: cdla-sharing-1.0` ของหน้า Dataset · ข้อความสัญญา https://cdla.dev/sharing-1-0/) |
| ผู้สร้าง | Bitext (ข้อมูลสังเคราะห์แบบผสม hybrid synthetic สำหรับ customer support ภาษาอังกฤษ) |
| วันที่สร้างไฟล์นี้ | 2026-12-19T08:53:31.811Z |

**เงื่อนไขของสัญญาที่เกี่ยวกับงานนี้:** ใช้ แก้ไข และเทรนโมเดลได้ · ถ้าเผยแพร่ข้อมูล (ทั้งต้นฉบับหรือที่แก้ไข เช่น `train.jsonl`) ต้องเผยแพร่ภายใต้ CDLA-Sharing-1.0 และแนบข้อความสัญญา · สัญญาไม่บังคับเงื่อนไขกับ "Results" (ผลจากการวิเคราะห์หรือเทรน เช่น LoRA adapter และไฟล์ predictions) · repository นี้จึง **ไม่ commit** ข้อความของ Dataset (`train.jsonl` · `val.jsonl` อยู่ที่ `~/hw/data/`) commit เฉพาะเลขแถวและ sha256 ใน `split.json`

## การแบ่ง (โจทย์หัวข้อ 2)

| กอง | เงื่อนไข | จำนวนแถว | ที่เลือก |
|---|---|---|---|
| กองเทรน | i mod 10 = 0–7 | 21,498 | **8,000** = `sorted(random.Random(200011650).sample(กองเทรน, 8000))` |
| กอง validation | i mod 10 = 8 | 2,687 | **800** = `sorted(random.Random(200011650).sample(กอง validation, 800))` |
| ห้ามใช้ | i mod 10 = 9 | 2,687 | 0 · ไม่ถูก select ไม่ถูกอ่าน ไม่ใช้เทรน เลือก checkpoint หรือปรับ prompt |

- `SEED` = int(sha256(nonce)[:8], 16) = **200011650** · i เริ่มที่ 0 ตามลำดับของ split `train`
- `split.json`: `train` และ `val` เป็นรายการ `{"id", "sha256"}` · `id` = เลขแถว i (string) · `sha256` = sha256 ของ `instruction` (UTF-8) หลังตัดช่องว่างหัวท้าย
- ตรวจลำดับแถว: เมื่อเรียงตามเลขแถว แต่ละ `intent` เป็นช่วงต่อเนื่องเดียว (ไฟล์ต้นฉบับเรียงตาม `intent`) → ผ่าน

## จำนวนแยกตามหมวด

| `category` | train | % | validation | % |
|---|---:|---:|---:|---:|
| `ACCOUNT` | 1,824 | 22.8 | 163 | 20.4 |
| `ORDER` | 1,187 | 14.8 | 133 | 16.6 |
| `REFUND` | 876 | 10.9 | 85 | 10.6 |
| `CONTACT` | 570 | 7.1 | 61 | 7.6 |
| `INVOICE` | 615 | 7.7 | 52 | 6.5 |
| `PAYMENT` | 602 | 7.5 | 48 | 6.0 |
| `FEEDBACK` | 562 | 7.0 | 67 | 8.4 |
| `DELIVERY` | 570 | 7.1 | 66 | 8.2 |
| `SHIPPING` | 587 | 7.3 | 61 | 7.6 |
| `SUBSCRIPTION` | 307 | 3.8 | 33 | 4.1 |
| `CANCEL` | 300 | 3.8 | 31 | 3.9 |
| **รวม** | **8,000** | 100.0 | **800** | 100.0 |

## จำนวนแยกตามเจตนา

| `category` | `intent` | train | validation |
|---|---|---:|---:|
| `ACCOUNT` | `create_account` | 316 | 31 |
| `ACCOUNT` | `delete_account` | 302 | 27 |
| `ACCOUNT` | `edit_account` | 317 | 24 |
| `ACCOUNT` | `recover_password` | 303 | 33 |
| `ACCOUNT` | `registration_problems` | 290 | 24 |
| `ACCOUNT` | `switch_account` | 296 | 24 |
| `ORDER` | `cancel_order` | 311 | 34 |
| `ORDER` | `change_order` | 291 | 37 |
| `ORDER` | `place_order` | 297 | 27 |
| `ORDER` | `track_order` | 288 | 35 |
| `REFUND` | `check_refund_policy` | 303 | 29 |
| `REFUND` | `get_refund` | 294 | 30 |
| `REFUND` | `track_refund` | 279 | 26 |
| `CONTACT` | `contact_customer_service` | 283 | 34 |
| `CONTACT` | `contact_human_agent` | 287 | 27 |
| `INVOICE` | `check_invoice` | 306 | 24 |
| `INVOICE` | `get_invoice` | 309 | 28 |
| `PAYMENT` | `check_payment_methods` | 290 | 25 |
| `PAYMENT` | `payment_issue` | 312 | 23 |
| `FEEDBACK` | `complaint` | 274 | 29 |
| `FEEDBACK` | `review` | 288 | 38 |
| `DELIVERY` | `delivery_options` | 290 | 32 |
| `DELIVERY` | `delivery_period` | 280 | 34 |
| `SHIPPING` | `change_shipping_address` | 282 | 27 |
| `SHIPPING` | `set_up_shipping_address` | 305 | 34 |
| `SUBSCRIPTION` | `newsletter_subscription` | 307 | 33 |
| `CANCEL` | `check_cancellation_fee` | 300 | 31 |
| | **รวม 27 เจตนา** | **8,000** | **800** |

## ความยาว (ตัวอักษร · min / median / mean / max)

| ช่อง | train | validation |
|---|---|---|
| `instruction` | 6 / 48 / 46.9 / 92 | 13 / 48 / 47.4 / 90 |
| `response` เดิม | 57 / 540 / 636.2 / 2441 | 94 / 533 / 629.5 / 2079 |
| `reply` (หลังตัด) | 57 / 300 / 295.1 / 300 | 94 / 300 / 295.1 / 300 |
| `response` ที่ถูกตัด | 7,490 (93.6%) | 743 (92.9%) |

## ข้อสังเกต

- ข้อความที่มีตัวแทนค่า เช่น `{{Order Number}}`: train 1,998 · validation 209 · ใช้ตามที่เป็น ไม่แทนค่า
- ข้อความไม่ซ้ำ (sha256): train 7,665 จาก 8,000 · validation 797 จาก 800 · ซ้ำข้ามชุด train ∩ validation 57 ข้อความ
- ข้อความมีคำสะกดผิดตามต้นฉบับ (ตั้งใจให้เหมือนลูกค้าจริง) · ไม่แก้
- ชุดวัดผลลับ 200 ข้อความมาจากแถว i mod 10 = 9 · ไม่มีในไฟล์ใดของงานนี้

## ไฟล์

| ไฟล์ | แถว | sha256 |
|---|---:|---|
| `split.json` | 8,800 | `f1ef9bbde54cd1fb2f740fda5259202d32f3f5eca300494c02fd96396da981d2` |
| `prompt.md` | 1 | `bd434372d4358ba097b02241c9d2c7ab7c134a97d8c2ec239d1aa732783217db` |
| `/root/hw/data/train.jsonl (ไม่ commit)` | 8,000 | `f633cf38d5550fff53e692f7a9bd3ef9b8761a899a3434deb70bb2f422583109` |
| `/root/hw/data/val.jsonl (ไม่ commit)` | 800 | `b0190a11e9af6e41dee0e478540ea7fa5f44c071a9c4c9f0ed3e943a68f83225` |
