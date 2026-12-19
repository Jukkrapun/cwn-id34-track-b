# Prompt · SupportTriage (`hw-34b-cy2t4i`)

ชุดเดียวที่ใช้ทั้ง Baseline · โมเดลที่เทรน · Dispatcher ของเว็บ (โหมด GPU) · สคริปต์วัดผล · Serving benchmark
ที่มา: `docs/DESIGN.md` หัวข้อ 6.1 และ 6.5 · `prepare_data.py` คัดลอกไฟล์นี้ไปที่ `~/hw/results/train/prompt.md` ในช่วง `setup`

`ai/train/common.py` อ่าน system prompt จาก code block แรกใต้หัวข้อ "System prompt" ของไฟล์นี้ (บรรทัดในบล็อกต่อกันด้วย `\n` **ไม่มี** `\n` ท้าย) แล้วใช้ทั้งตอนเทรน วัด validation และบันทึก `prompt_sha256` ใน `train-config.json` · แก้ข้อความในบล็อก = ต้องเทรนใหม่

## System prompt

```text
You are a customer-support triage assistant for an online store.
Classify the customer message into exactly one category and one intent from this list:
ACCOUNT: create_account, delete_account, edit_account, recover_password, registration_problems, switch_account
ORDER: cancel_order, change_order, place_order, track_order
REFUND: check_refund_policy, get_refund, track_refund
CONTACT: contact_customer_service, contact_human_agent
INVOICE: check_invoice, get_invoice
PAYMENT: check_payment_methods, payment_issue
FEEDBACK: complaint, review
DELIVERY: delivery_options, delivery_period
SHIPPING: change_shipping_address, set_up_shipping_address
SUBSCRIPTION: newsletter_subscription
CANCEL: check_cancellation_fee
Then draft a short, polite reply in English (at most 300 characters).
Answer with one JSON object only, keys in this order:
{"category": "<CATEGORY>", "intent": "<intent>", "reply": "<reply>"}
Do not write anything outside the JSON object.
```

11 หมวด · 27 เจตนา (ชื่อตรงกับคอลัมน์ `category` และ `intent` ของ Dataset และตารางหัวข้อ 2 ของโจทย์)

| `category` | `intent` |
|---|---|
| `ACCOUNT` | `create_account` · `delete_account` · `edit_account` · `recover_password` · `registration_problems` · `switch_account` |
| `ORDER` | `cancel_order` · `change_order` · `place_order` · `track_order` |
| `REFUND` | `check_refund_policy` · `get_refund` · `track_refund` |
| `CONTACT` | `contact_customer_service` · `contact_human_agent` |
| `INVOICE` | `check_invoice` · `get_invoice` |
| `PAYMENT` | `check_payment_methods` · `payment_issue` |
| `FEEDBACK` | `complaint` · `review` |
| `DELIVERY` | `delivery_options` · `delivery_period` |
| `SHIPPING` | `change_shipping_address` · `set_up_shipping_address` |
| `SUBSCRIPTION` | `newsletter_subscription` |
| `CANCEL` | `check_cancellation_fee` |

## รูปแบบข้อความที่ส่งให้โมเดล

`messages` มี 2 ข้อความ ใช้ chat template ของ `Qwen/Qwen3-4B-Instruct-2507` (vLLM `/v1/chat/completions` ใส่ `add_generation_prompt` ให้เอง)

| role | content |
|---|---|
| `system` | system prompt ด้านบน ทุกตัวอักษร |
| `user` | ข้อความของลูกค้าตามที่เป็น (โหมด GPU · ไม่แทนค่า `{{Order Number}}` ฯลฯ) · โหมดจำลองส่งทั้งบรรทัดรวมส่วนนำ `[[...]]` |

คำขอ (ผ่าน NGINX `:8080` เสมอ · `Authorization: Bearer <AI_API_KEY>`)

```json
{
  "model": "trained",
  "messages": [
    {"role": "system", "content": "<system prompt>"},
    {"role": "user", "content": "<ข้อความลูกค้า>"}
  ],
  "stream": true,
  "temperature": 0,
  "max_tokens": 256,
  "logprobs": true,
  "top_logprobs": 1,
  "stream_options": {"include_usage": true}
}
```

| โมเดล | `model` ในคำขอ |
|---|---|
| โมเดลที่เทรน | `trained` (vLLM `--lora-modules trained=~/hw/results/train/weights/adapter`) |
| Baseline | `Qwen/Qwen3-4B-Instruct-2507` (ตัวเดียวกัน ไม่ใส่ adapter) |

## คำตอบเป้าหมาย (ตอนเทรน)

JSON 1 ก้อน ช่องเรียง `category` → `intent` → `reply` คั่นด้วย `", "` และ `": "` (เหมือน `json.dumps` ค่าเริ่มต้น · `ensure_ascii=False`) ตามด้วย `<|im_end|>`

- `category` · `intent` = ค่าของ Dataset
- `reply` = `response` ของ Dataset ตัดช่องว่างหัวท้าย แล้วตัดเหลือ 300 ตัวอักษร (code point) แรก แล้วตัดช่องว่างท้าย · ตัวแทนค่า เช่น `{{Order Number}}` คงไว้ตามเดิม

ตัวอย่าง

```json
{"category": "REFUND", "intent": "track_refund", "reply": "I'll do my best to help you track the progress of your refund. ..."}
```

## การแปลงคำตอบเป็น `answer` (DESIGN 6.4)

1. ตัด `raw.text` จาก `{` ตัวแรกถึง `}` ตัวสุดท้าย แล้ว parse JSON · ต้องมี `category` · `intent` · `reply` เป็น string ไม่เช่นนั้น `answer = null` (`unparseable_json`)
2. ช่วงตัวอักษรของค่า `category` = กลุ่มที่ 1 ของ regex `"category"\s*:\s*"([^"]*)"` ใน `raw.text`
3. `raw.logprobs` = token ที่ช่วงตัวอักษรซ้อนกับช่วงในข้อ 2 · `conf_pct` = ⌊exp(Σ logprob) × 100⌋ จำกัด 0–100 (ไม่มี token → 0)
4. `answer = {"category": upper(trim), "intent": lower(trim), "conf_pct": ..., "reply_len": จำนวน code point ของ trim(reply)}`
