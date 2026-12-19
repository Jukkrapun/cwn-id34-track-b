# COMPARE · SupportTriage (M4 · `hw-34b-cy2t4i`)

- **โมเดล:** Baseline = `Qwen/Qwen3-4B-Instruct-2507` ไม่ใส่ adapter · Trained = โมเดลเดียวกัน + LoRA `trained` (QLoRA NF4 · rank 16 · alpha 32 · 7 target modules · 33,030,144 พารามิเตอร์ที่เทรน · `adapter.tar.gz`)
- **ค่าที่ใช้ทั้ง 2 รอบ:** system prompt ชุดเดียวกัน (`prompt.md` · `prompt_sha256 = 91f70ed1…9294`) · `temperature = 0` · `max_tokens = 256` · `logprobs: true` · `top_logprobs: 1` · `conf_pct` = ⌊exp(Σ logprob ของ token ในค่า `category`) × 100⌋ · `seed = 200011650` (`train-config.json`)
- **การเทรน:** 8,000 แถว · 2 epoch · 1,000 step (batch 16 = micro-batch 8 × grad-accum 2) · `learning_rate` 2e-4 (warmup 30 step แล้ว cosine) · GPU 0 ใบเดียว · เทรน 2,372.3 s (39.5 นาที · wall 2,396.4 s) · ช่วง `train` ใน heartbeat 09:11:28–09:51:26 UTC (40.0 นาที ≤ 60)
- **checkpoint:** `epoch-2` (กติกา: `val_metric` สูงสุด แล้ว `val_loss` ต่ำสุด · ใช้ validation เท่านั้น) · epoch 1 และ 2 ได้ `val_metric` 0.999 เท่ากัน epoch 2 มี `val_loss` ต่ำกว่า (0.454923 < 0.479445)
- **การวัด:** ทุกคำขอของ `val_predictions.jsonl` ส่งผ่าน NGINX `127.0.0.1:8080` แบบที่ 3 บนเครื่องที่เช่า (ช่วง `eval` 2026-12-19 09:53 UTC) · `8001` / `8002` = 399 / 401 คำขอต่อโมเดล · HTTP 200 ทุกบรรทัด · error 0 · ทุก `request_id` พบใน `nginx_access.log` 1 ครั้ง

---

## 1. ตัวชี้วัดบน validation (M4a)

คำนวณซ้ำจาก `results/train/val_predictions.jsonl` (1,600 บรรทัด = 800 `baseline` + 800 `trained` · `id` ไม่ซ้ำ) ด้วยสูตรหัวข้อ 6 ของโจทย์ (`answer` เป็น `null` หรือหมวดนอก 11 หมวด = FN ของหมวดในเฉลย ไม่เป็น FP · F1 เฉลี่ยจากค่าที่ยังไม่ปัดแล้วปัดครั้งเดียว) · ได้ค่าเดียวกับ `val_metrics.json`

| ตัวชี้วัด | Baseline | Trained | ส่วนต่าง (Trained − Baseline) |
|---|---:|---:|---:|
| **`macro_f1_category`** (ตัวชี้วัดหลัก · 3 ตำแหน่ง) | **0.891** (0.89109) | **0.999** (0.99857) | **+0.108** (ไม่ปัด +0.1075) |
| `acc_intent` (1 ตำแหน่ง) | 81.3 (650/800 = 81.25 · ปัดครึ่งขึ้น) | 99.9 (799/800) | +18.6 |
| `json_valid_pct` | 100.0 | 100.0 | 0.0 |
| `category` ผิด | 69 / 800 | 1 / 800 | −68 |
| `intent` ผิด | 150 / 800 | 1 / 800 | −149 |
| `conf_pct` เฉลี่ย | 98.0 | 99.0 | |
| `completion_tokens` เฉลี่ย · `reply_len` เฉลี่ย | 47.8 · 133.2 | 80.5 · 295.8 | |

- `acc_intent` ของ Baseline = 81.25 พอดี · ใช้การปัดครึ่งขึ้น (แบบเดียวกับ `val_metrics.json`) ได้ 81.3 · ถ้าปัดแบบ banker's rounding ของ Python `round()` จะได้ 81.2 · ตัวชี้วัดหลัก (`macro_f1_category`) ไม่มีปัญหานี้
- ส่วนต่างตัวชี้วัดหลัก +0.108 ผ่านเกณฑ์ ≥ 0.050 (C2b) และ 0.999 ถึงค่าเป้าหมาย ≥ 0.850 (C2c) บน validation · ค่าบนชุดลับผู้สอนเป็นผู้คำนวณ

F1 รายหมวด (`val_metrics.json` · คำนวณซ้ำตรงกัน)

| หมวด (จำนวนในเฉลย) | Baseline TP / FP / FN → F1 | Trained TP / FP / FN → F1 |
|---|---|---|
| `ACCOUNT` (163) | 162 / 2 / 1 → 0.9908 | 163 / 0 / 0 → 1.0000 |
| `ORDER` (133) | 127 / 18 / 6 → 0.9137 | 133 / 0 / 0 → 1.0000 |
| `REFUND` (85) | 82 / 21 / 3 → 0.8723 | 85 / 0 / 0 → 1.0000 |
| `FEEDBACK` (67) | 54 / 7 / 13 → 0.8438 | 67 / 0 / 0 → 1.0000 |
| `DELIVERY` (66) | 40 / 3 / 26 → **0.7339** | 65 / 0 / 1 → 0.9924 |
| `CONTACT` (61) | 61 / 6 / 0 → 0.9531 | 61 / 0 / 0 → 1.0000 |
| `SHIPPING` (61) | 59 / 8 / 2 → 0.9219 | 61 / 1 / 0 → 0.9919 |
| `INVOICE` (52) | 51 / 0 / 1 → 0.9903 | 52 / 0 / 0 → 1.0000 |
| `PAYMENT` (48) | 48 / 4 / 0 → 0.9600 | 48 / 0 / 0 → 1.0000 |
| `SUBSCRIPTION` (33) | 33 / 0 / 0 → 1.0000 | 33 / 0 / 0 → 1.0000 |
| `CANCEL` (31) | 14 / 0 / 17 → **0.6222** | 31 / 0 / 0 → 1.0000 |

### 1.1 Error analysis บน validation (ตัวอย่างจริงจาก `val_predictions.jsonl` · ข้อความจาก Dataset สาธารณะ แถวตาม `id` ใน `split.json` ตรวจ sha256 ตรงแล้ว)

**Trained ผิด 2 รายการ (ทั้งคู่เป็นคู่ที่ใกล้กันจริงในชุดป้ายกำกับ)**

| `id` | ข้อความ (Dataset) | เฉลย | Trained ตอบ | สาเหตุ |
|---|---|---|---|---|
| `12888` | I have problems with the options for shipment | `DELIVERY` / `delivery_options` | `SHIPPING` / `delivery_options` (`conf_pct` 99) | คำว่า "shipment" ดึงไปหมวด `SHIPPING` · `intent` ถูกแต่ `category` ผิด ทำให้ `intent` กับ `category` ไม่เข้าคู่กัน (เป็นบรรทัดเดียวใน 800 ที่ไม่เข้าคู่) · Baseline ก็ตอบ `SHIPPING` เหมือนกัน |
| `26118` | I espect a goddamn reimbursement of {{Currency Symbol}}{{Refund Amount}} | `REFUND` / `track_refund` | `REFUND` / `get_refund` (`conf_pct` 99) | "expect a reimbursement" อ่านได้ทั้ง "ขอเงินคืน" และ "ติดตามเงินคืน" · ข้อความคล้ายกัน `26078` (i expect a rebate of …) Trained ตอบ `track_refund` ถูก · `category` ถูก จึงไม่กระทบตัวชี้วัดหลัก |

**Baseline ผิด `category` 69 รายการ · 6 คู่ที่พบบ่อย (เฉลย → ที่ตอบ)**

| คู่ | จำนวน | ตัวอย่าง (`id` · ข้อความ · Baseline ตอบ) | สาเหตุ |
|---|---:|---|---|
| `DELIVERY` → `ORDER` | 18 | `12148` · is it possible to place na order from {{Delivery Country}} · `ORDER` / `place_order` | ถามว่าส่งไปประเทศ/เมืองนั้นได้ไหม (ป้าย `delivery_options`) แต่มีคำว่า "place an order" |
| `CANCEL` → `REFUND` | 12 | `2978` · want help to check the early termination penalties · `REFUND` / `check_refund_policy` (`conf_pct` 77) | ไม่รู้ว่าค่าปรับยกเลิกสัญญาอยู่หมวด `CANCEL` |
| `FEEDBACK` → `REFUND` | 9 | `7148` · help filing a customer reclamation against ur company · `REFUND` / `get_refund` | ตีความ "reclamation / claim" เป็นการเรียกเงินคืน (ในชุดป้ายนี้ = `complaint`) |
| `DELIVERY` → `SHIPPING` | 8 | `12118` · how can I check the shipping methods? · `SHIPPING` / `delivery_options` (`conf_pct` 77) | วิธีจัดส่งอยู่หมวด `DELIVERY` ส่วน `SHIPPING` เป็นเรื่องที่อยู่จัดส่ง · ป้าย `intent` ถูกแต่หมวดผิด |
| `CANCEL` → `PAYMENT` | 4 | `3008` · (ข้อความถามเรื่องค่าธรรมเนียมการถอนเงิน · ไม่ยกข้อความเพราะซ้ำกับข้อความในชุดวัดผลลับ) · `PAYMENT` / `payment_issue` | "withdrawal charge" อ่านเป็นค่าธรรมเนียมการเงิน |
| `FEEDBACK` → `CONTACT` | 4 | `7088` · where can I make a consumer claim against your company? · `CONTACT` / `contact_customer_service` | มองเป็นการติดต่อฝ่ายบริการ |

- Trained ตอบ 6 ตัวอย่างนี้ถูกทั้ง `category` และ `intent`
- Baseline ผิด `intent` 150 รายการ · คู่ที่พบบ่อย: `get_invoice` → `check_invoice` 20 · `set_up_shipping_address` → `change_shipping_address` 16 · `switch_account` → `edit_account` 16 · `delivery_period` → `track_order` 14 · `check_cancellation_fee` → `check_refund_policy` 12 · `track_refund` → `get_refund` 10 · `complaint` → `get_refund` 9
- Baseline ตอบ `intent` นอก 27 เจตนา 7 บรรทัด (ทั้งหมดหมวด `SUBSCRIPTION`: `cancel_subscription` 3 · `cancel` 2 · `check_subscription` 1 · `check_subscription_status` 1) และ `intent` ไม่เข้าคู่กับ `category` 11 บรรทัด · Trained ไม่มีทั้ง 2 แบบ
- Baseline มั่นใจเกินจริง: 50 จาก 69 รายการที่ผิดหมวดมี `conf_pct` ≥ 90 (มัธยฐาน 99) → `conf_pct` ของ Baseline ใช้แยกคำตอบผิดไม่ได้ · ใน 69 รายการนี้ 29 รายการเกี่ยวกับหมวดเรื่องเงิน (`CANCEL` · `REFUND` · `PAYMENT`) ซึ่งเปลี่ยนสถานะ R1 ได้โดยตรง
- สรุป: ความผิดของ Baseline มาจาก **นิยามหมวดของ Dataset** (เช่น ค่าปรับยกเลิก = `CANCEL` · คำร้องเรียน = `FEEDBACK` · วิธีจัดส่ง = `DELIVERY`) ซึ่งเดาจากชื่อหมวดใน system prompt ไม่ได้ · การเทรนสอนนิยามเหล่านี้โดยตรง

### 1.2 ชุดวัดผลลับ 200 ข้อความ (`results/quality/`)

ไม่มีเฉลย จึงไม่มีค่าตัวชี้วัดในเอกสารนี้ (ผู้สอนแจ้งกลับหลังตรวจ) · สิ่งที่ยืนยันได้จากไฟล์:

- ครบ 200/200 ทั้ง 2 ไฟล์ · `id` ไม่ซ้ำ ตรงกับ `manifest.csv` · HTTP 200 ทุกบรรทัด · error 0 · `json_valid` 100% · `8001` / `8002` = Baseline 100 / 100 · Trained 99 / 101 · ทุก `request_id` พบใน `nginx_access.log` 1 ครั้ง · `eval_hidden.py --check` ผ่าน
- `category` ที่ทาย: Trained = 18 ข้อความต่อหมวดใน 9 หมวด และ 19 ใน `ACCOUNT` · `ORDER` · Baseline = `REFUND` 29 · `ORDER` 22 · `CONTACT` · `PAYMENT` · `ACCOUNT` · `SHIPPING` 20 · `INVOICE` · `SUBSCRIPTION` 18 · `FEEDBACK` 13 · `DELIVERY` 11 · `CANCEL` 9
- สองโมเดลตอบ `category` ตรงกัน 176/200 · 24 รายการที่ต่างเป็นคู่หมวดเดียวกับที่ Baseline ผิดบน validation ทุกรายการ: Trained `CANCEL` ← Baseline `REFUND` 7 / `PAYMENT` 2 · Trained `DELIVERY` ← `ORDER` 5 / `SHIPPING` 2 · Trained `FEEDBACK` ← `REFUND` 4 / `CONTACT` 2 · Trained `ORDER` ← `FEEDBACK` 1 / `ACCOUNT` 1
- Trained: `conf_pct` ต่ำสุด 99 · `intent` อยู่ใน 27 เจตนาและเข้าคู่กับ `category` ทุกบรรทัด · Baseline: `intent` นอก 27 เจตนา 2 บรรทัด · ไม่เข้าคู่กับ `category` 5 บรรทัด · `conf_pct` < 90 อยู่ 9 บรรทัด

> คาดว่าบนชุดลับ Trained ถึงเป้าหมาย ≥ 0.850 (C2c) และดีกว่า Baseline ≥ 0.050 (C2b) เพราะ (1) validation ได้ 0.999 เทียบ 0.891 (2) ข้อความในชุดลับมาจาก Dataset เดียวกันและเป็นรูปแบบเดียวกัน (3) 24 รายการที่สองโมเดลตอบต่างกันเป็นคู่หมวดที่ Baseline ผิดเป็นระบบบน validation

---

## 2. รายการของชุดวัดผลลับที่โมเดลที่เทรนอาจตอบผิด (M4b)

วิธีดู: อ่านคำตอบของ Trained ใน `predictions.jsonl` ครบ 200 รายการเทียบกับข้อความ (ไม่ใส่ข้อความของชุดลับในเอกสารนี้) โดยดูเพิ่มเฉพาะ (1) รายการที่ผลรวม logprob ของ token ในค่า `category` ต่ำที่สุด (2) 24 รายการที่ Trained ตอบต่างจาก Baseline (3) `intent` ที่ไม่เข้าคู่กับ `category` (ไม่มี) · ตัดสินตามนิยามหมวดของ Dataset (เดียวกับที่ใช้ใน 1.1)

**ผล: ไม่พบรายการที่มั่นใจว่า Trained ตอบ `category` ผิด** · ทุกรายการที่อ่านเข้ากับนิยามหมวดของ Dataset · ตารางด้านล่างคือ 5 รายการที่ **เสี่ยงผิดมากที่สุด** (logprob ของ `category` ต่ำสุด 5 อันดับแรก และทุกรายการ Baseline ตอบต่าง) พร้อมเหตุผลที่อาจผิด · เราประเมินเองว่ารายการเหล่านี้ **น่าจะถูก** จึงไม่ยืนยันว่าผิด

| # | `id` | Trained ตอบ | Baseline ตอบ | Σ logprob ของ `category` | เหตุผลที่อาจผิด |
|---|---|---|---|---:|---|
| 1 | `2fef7f26` | `CANCEL` / `check_cancellation_fee` | `REFUND` / `check_refund_policy` | −0.00487 | คำที่ใช้ถามค่าธรรมเนียมกำกวม อ่านได้ทั้งค่าปรับยกเลิก (`CANCEL`) และเรื่องเงินคืน/การชำระ · เป็นคู่ `CANCEL` ↔ `REFUND` แบบเดียวกับ validation |
| 2 | `217e6eac` | `DELIVERY` / `delivery_period` | `ORDER` / `track_order` | −0.00347 | ถามว่าเมื่อไรจะได้ของ · อ่านเป็นการติดตามคำสั่งซื้อ (`ORDER`) ได้ · คู่ `DELIVERY` ↔ `ORDER` |
| 3 | `904809b4` | `DELIVERY` / `delivery_period` | `ORDER` / `track_order` | −0.00280 | เหมือน #2 (คู่ `DELIVERY` ↔ `ORDER`) |
| 4 | `238c6084` | `ORDER` / `place_order` | `FEEDBACK` / `complaint` | −0.00278 | ข้อความสะกดผิดจนกำกวม (อาจหมายถึงซื้อสินค้า หรือเรื่องอื่น) |
| 5 | `5d8c945d` | `DELIVERY` / `delivery_options` | `SHIPPING` / `delivery_options` | −0.00137 | คู่ `DELIVERY` ↔ `SHIPPING` เป็นคู่เดียวกับที่ Trained ผิดบน validation (`12888`) |

ข้อสังเกต: logprob รวมของ `category` ทุกรายการของ Trained สูงกว่า −0.005 (`conf_pct` 99) และการกระจายของหมวดที่ทาย (18–19 ต่อหมวด) เข้ากับชุดลับที่น่าจะสุ่มแบบแบ่งชั้นตามหมวด จึงคาดว่า Trained ผิดบนชุดลับน้อยมาก · **ข้อนี้ (M4b) อาจไม่ได้คะแนน** เพราะเกณฑ์ต้องการ ≥ 3 `id` ที่ผิดจริงตามเฉลยลับ ≥ 80% และเราไม่ระบุว่ารายการที่เราเชื่อว่าถูกเป็นรายการที่ผิด

---

## 3. Overfitting (M4c)

`train_loss` = ค่าเฉลี่ยต่อ epoch ของ `train-log.csv` (500 step ต่อ epoch · 1,000 step) · `val_loss` และ `val_metric` (`macro_f1_category` บน validation 800 แถว · greedy 40 token แรก) จาก `val-log.csv` · loss คิดเฉพาะ token ของคำตอบ (JSON ทั้ง `category` · `intent` · `reply` + `<|im_end|>`)

| epoch | step | `train_loss` (เฉลี่ยทั้ง epoch) | `train_loss` (เฉลี่ย 50 step สุดท้าย) | `val_loss` | `val_metric` | ข้อสังเกต |
|---:|---:|---:|---:|---:|---:|---|
| 1 | 500 | 0.6090 | 0.4910 | 0.479445 | 0.999 | หมวดอิ่มตัวตั้งแต่ epoch 1 |
| **2** | 1,000 | 0.4208 | 0.4080 | **0.454923** | 0.999 | `val_loss` ยังลด → เลือก `epoch-2` |

**ข้อสรุป:** **ยังไม่พบ Overfitting** ใน 2 epoch · `train_loss` ลดจาก 0.6090 เป็น 0.4208 (−30.9%) และ `val_loss` ลดตามจาก 0.479445 เป็น 0.454923 (−5.1%) ไม่มีช่วงที่ `val_loss` เพิ่มขณะ `train_loss` ลด · ช่องว่างระหว่าง `train_loss` ช่วงท้าย (0.4080) กับ `val_loss` (0.4549) เล็ก · ส่วนที่ loss ยังลดเป็นข้อความ `reply` เป็นหลัก เพราะการจัดหมวด (`val_metric`) อิ่มตัวที่ 0.999 ตั้งแต่ epoch 1 · ข้อจำกัด: validation มีข้อความซ้ำกับชุดเทรน 57 ข้อความ (`DATA-CARD.md`) และ Dataset เป็นการแต่งประโยคจากแม่แบบ ค่า 0.999 จึงน่าจะสูงกว่าที่จะได้กับข้อความลูกค้าจริงที่ไม่ได้มาจาก Dataset

**สิ่งที่ควรทำต่อ**

1. เทรน 1 epoch (500 step ราว 20 นาที) ก็พอสำหรับการจัดหมวด เพราะ `val_metric` ของ epoch 1 = epoch 2 = 0.999 · ประหยัดเวลาเช่าราวครึ่งหนึ่งของช่วง `train` · เก็บ epoch 2 ไว้เฉพาะเมื่อต้องการ `reply` ที่ดีขึ้น
2. ตัดข้อความที่ซ้ำกับชุดเทรน (57 ข้อความ) ออกจาก validation หรือแบ่ง validation ตามกลุ่มแม่แบบประโยค เพื่อให้ค่าบน validation สะท้อนข้อความที่ไม่เคยเห็นจริง
3. เพิ่มกติกาฝั่งเว็บ: ถ้า `intent` ไม่เข้าคู่กับ `category` (เช่น `id` `12888`) ให้ลด `conf_pct` หรือขึ้น `WARN` · กรณีนี้เป็นสัญญาณเดียวที่เห็นได้ของคำตอบที่ผิด เพราะ `conf_pct` ของคำตอบผิดยังสูง (99)
