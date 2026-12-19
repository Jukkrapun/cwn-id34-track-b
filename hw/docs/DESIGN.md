# Design · SupportTriage (แทร็ก B ข้อ 5 · `hw-34b-cy2t4i`)

อ้างอิง: [REQUIREMENTS.md](REQUIREMENTS.md) · [USER-STORIES.md](USER-STORIES.md)

## 1. การตัดสินใจหลัก

| เรื่อง | เลือก | เหตุผล |
|---|---|---|
| เว็บ | Next.js 15 (App Router · TypeScript · Node runtime) พอร์ต **3430** | หน้าเว็บและ API อยู่ใน process เดียว · รองรับ Route Handler แบบสตรีม (SSE) |
| ฐานข้อมูล | PostgreSQL 16 (`postgres:16-alpine`) · ไลบรารี `pg` เขียน SQL ตรง | Outbox ต้องใช้ `FOR UPDATE SKIP LOCKED` และ advisory lock |
| Dispatcher | อยู่ **ใน container `web`** เริ่มจาก `instrumentation.ts` (`register()`) เมื่อ `NEXT_RUNTIME=nodejs` · web รัน 1 replica | service ใน `docker-compose.yml` ต้องชื่อ `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1` เท่านั้น · Dispatcher กับ SSE relay อยู่ process เดียวกันจึงส่ง chunk ถึงเบราว์เซอร์ได้ทันที |
| กติกาสถานะ | โมดูล `lib/rules.ts` ในเว็บ ใช้ชุดเดียวทั้ง `AI_MODE=mock` และ `AI_MODE=gpu` | ฝั่ง AI ส่งกลับเฉพาะผลของโมเดล (กติกากลาง) |
| AI ฝั่งเครื่องเช่า | vLLM 1 replica ต่อ GPU (`8001` GPU 0 · `8002` GPU 1) หลัง NGINX `least_conn` พอร์ต `8080` | ตามตาราง 2 แทร็กของโจทย์กลาง |
| ตัวประมวลผลจำลอง | FastAPI (Python 3.12) image เดียว รัน 2 container `mock-ai-0` (`:8001`) · `mock-ai-1` (`:8002`) | API เดียวกับ vLLM (OpenAI-compatible) |
| Session | cookie `HttpOnly` · `SameSite=Lax` ที่เซ็นด้วย `SESSION_SECRET` (JWT ผ่าน `jose`) · รหัสผ่านเก็บเป็น bcrypt | ไม่มีความลับใดส่งไปเบราว์เซอร์ |
| เวลา | เก็บเป็น `timestamptz` (UTC) · รายงานแปลงเป็น Asia/Bangkok ใน SQL | G9 |

## 2. Architecture

```mermaid
flowchart LR
    subgraph LOCAL["เครื่องเรา · docker compose"]
        B["เบราว์เซอร์"]
        subgraph WEB["web · Next.js :3430"]
            UI["หน้าเว็บ + API Route"]
            RE["Rule engine R1-R4 · G7"]
            DP["Dispatcher (G4 · G5)"]
            SSE["SSE relay (EventEmitter)"]
        end
        DB[("db · PostgreSQL (Outbox)")]
        subgraph MOCK["โหมดจำลอง AI_MODE=mock"]
            NM["nginx :8080 least_conn"]
            M0["mock-ai-0 :8001"]
            M1["mock-ai-1 :8002"]
        end
    end
    subgraph RENT["เครื่องที่เช่า · 1 โหนด × 2 GPU · AI_MODE=gpu"]
        NG["NGINX :8080 least_conn + Failover"]
        V0["vLLM GPU 0 · 127.0.0.1:8001"]
        V1["vLLM GPU 1 · 127.0.0.1:8002"]
    end
    B -->|"HTTP :3430 (cookie session)"| UI
    B -.->|"SSE /api/items/id/stream"| SSE
    UI <--> DB
    DP <--> DB
    DP --> RE
    DP --> SSE
    DP -->|"POST /v1/chat/completions · Bearer key · stream"| NM
    DP -->|"POST /v1/chat/completions · Bearer key · stream"| NG
    NM --> M0
    NM --> M1
    NG --> V0
    NG --> V1
```

- เครื่องที่เช่าเรียกกลับมาหาเครื่องเราไม่ได้ Dispatcher จึงเป็นฝ่ายเรียก NGINX เสมอ · ไม่มีโบรกเกอร์ข้อความ
- `AI_BASE_URL` ชี้ `http://nginx:8080` (โหมดจำลอง) หรือ `http://<ip เครื่องเช่า>:<พอร์ตที่ map ไป 8080>` (โหมด GPU) · เปลี่ยนที่ `.env` อย่างเดียว

## 3. ER

```mermaid
erDiagram
    USERS ||--o{ BATCHES : "submits"
    BATCHES ||--|{ ITEMS : "contains"
    ITEMS ||--o{ ATTEMPTS : "sent as"
    ITEMS ||--o{ OVERRIDES : "corrected by"
    USERS ||--o{ OVERRIDES : "makes"
    USERS {
        int id PK
        text username UK
        text password_hash
        text role "submitter reviewer admin"
        text unit "U1 U2 or null"
    }
    BATCHES {
        bigint id PK "serial = receive order"
        int user_id FK
        text unit
        boolean urgent
        int item_count
        timestamptz created_at
    }
    ITEMS {
        uuid id PK
        bigint batch_id FK
        int idx "line order from 1 = data-item"
        text unit
        boolean urgent
        text line "full line as submitted"
        text customer_text "line without mock prefix"
        int text_len "L"
        text status "QUEUED PROCESSING OK WARN ALERT INVALID ERROR"
        text system_status "status from rules = data-original-status"
        bigint seq "data-seq, null until first pick"
        int attempts "0-3"
        text last_upstream "X-Upstream"
        text last_request_id "X-Request-Id"
        int ttft_ms
        text reply_draft
        jsonb raw
        jsonb answer
        text error
        timestamptz received_at
        timestamptz picked_at
        timestamptz finished_at
    }
    ATTEMPTS {
        bigint id PK
        uuid item_id FK
        int n "1-3"
        timestamptz t_send
        timestamptz t_first
        timestamptz t_end
        int http_status
        text x_upstream
        text request_id
        text error
    }
    OVERRIDES {
        bigint id PK
        uuid item_id FK
        text from_status
        text to_status
        text reason
        int reviewer_id FK
        timestamptz created_at
    }
    DISPATCHER_STATE {
        int id PK "always 1"
        boolean paused
        int consecutive_urgent
    }
    UPSTREAM_STATS {
        text upstream PK
        int count "responses since reset"
        timestamptz last_ok_at
        timestamptz last_fail_at
        text last_result "ok fail"
    }
```

- `seq` มาจาก sequence `item_seq` (เริ่ม 1 เพิ่มทีละ 1 ทั้งระบบ) · reset ด้วย `ALTER SEQUENCE item_seq RESTART WITH 1`
- index: `items (status, urgent, batch_id, idx)` สำหรับการหยิบ · `items (unit, received_at)` สำหรับหน้าผลและรายงาน

## 4. Sequence · งาน 1 ชุดจนถึงคำตอบร่างที่สตรีมถึงเบราว์เซอร์

```mermaid
sequenceDiagram
    actor U as เจ้าหน้าที่ทีมแชต
    participant W as เว็บ Next.js
    participant DB as PostgreSQL Outbox
    participant D as Dispatcher ใน web
    participant N as NGINX least_conn
    participant G as vLLM GPU 0 หรือ GPU 1
    U->>W: POST /api/batches (lines, urgent)
    W->>W: ตรวจ G1 G2 G3
    W->>DB: advisory lock แล้วนับ P (G6)
    alt ผิด G1 G2 G3
        W-->>U: 400 + ข้อความใน submit-error
    else ชุดปกติและ P + n เกิน 200
        W-->>U: 429 + Retry-After
    else รับ
        W->>DB: INSERT batch + items สถานะ QUEUED
        W-->>U: 201 รับแล้ว
    end
    U->>W: เปิด /items/id
    W-->>U: หน้า + EventSource /api/items/id/stream
    loop จนคิวว่าง
        D->>DB: หยิบรายการถัดไปตาม G4 (FOR UPDATE SKIP LOCKED) ได้ seq
        D->>N: POST /v1/chat/completions + Bearer key (stream true)
        N->>G: least_conn
        G-->>N: SSE chunks + logprobs
        N-->>D: chunks + X-Upstream + X-Request-Id
        D-->>W: delta ผ่าน EventEmitter
        W-->>U: event delta ต่อท้าย reply-draft และ data-ttft-ms
        alt ล้มเหลวและ attempts น้อยกว่า 3
            D->>N: ส่งซ้ำ (G5)
        else สำเร็จ
            D->>D: แปลง answer และคิด R1-R4 G7
            D->>DB: บันทึก raw answer status
            W-->>U: event final สถานะสุดท้าย
        else ล้มเหลวครั้งที่ 3
            D->>DB: status ERROR
            W-->>U: event final ERROR
        end
    end
```

## 5. State ของรายการ

```mermaid
stateDiagram-v2
    [*] --> QUEUED: รับชุดที่ผ่าน G1 G2 G3 G6
    QUEUED --> PROCESSING: Dispatcher หยิบตาม G4 ได้ data-seq
    PROCESSING --> PROCESSING: ล้มเหลว และยังส่งไม่ครบ 3 ครั้ง (G5)
    PROCESSING --> ERROR: ล้มเหลวครั้งที่ 3
    PROCESSING --> Final: ได้คำตอบ คิด R1-R4 แล้วเลือกตาม G7
    state Final {
        OK
        WARN
        ALERT
        INVALID
    }
    Final --> Final: หัวหน้ากะแก้ผล (G8) เก็บป้ายเดิม ผู้แก้ เวลา
    ERROR --> [*]: ผู้ส่งงานกดส่งใหม่ สร้างรายการใหม่
    Final --> [*]
```

- `system_status` ถูกเขียนครั้งเดียวตอนออกจาก `PROCESSING` และไม่เปลี่ยนเมื่อแก้ผล → `data-original-status`
- `POST /api/test/reset` ลบทุกรายการ (ไม่มีสถานะใดค้าง)

## 6. API contract · Dispatcher ↔ NGINX

### 6.1 คำขอ

```http
POST {AI_BASE_URL}/v1/chat/completions
Authorization: Bearer <AI_API_KEY>
Content-Type: application/json
Accept: text/event-stream
X-Item-Id: <items.id>
X-Attempt: <1|2|3>
```

```json
{
  "model": "<AI_MODEL>",
  "messages": [
    {"role": "system", "content": "<system prompt หัวข้อ 6.5>"},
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

- 1 คำขอต่อ 1 รายการ · `AI_MODEL` = `triage` (ชื่อ LoRA adapter ใน vLLM `--lora-modules triage=<path>`) สำหรับโมเดลที่เทรน · `Qwen/Qwen3-4B-Instruct-2507` สำหรับ Baseline
- โหมดจำลองส่ง **ทั้งบรรทัด** (รวมส่วนนำ `[[...]]`) เป็น `user` content เพื่อให้ mock อ่านส่วนนำได้ · โหมด GPU ส่งข้อความลูกค้าตามที่เป็น
- `X-Attempt` ใช้กับ mock เพื่อจำลอง `fail2` แบบไม่มี state ข้าม container (6.6)

### 6.2 คำตอบ (สำเร็จ)

`200` · `Content-Type: text/event-stream` · NGINX แนบ `X-Upstream` และ `X-Request-Id` (32 ตัวอักษรฐาน 16) · บรรทัด `data:` ต่อ chunk:

```text
data: {"id":"...","choices":[{"index":0,"delta":{"role":"assistant","content":""},"logprobs":null}]}
data: {"id":"...","choices":[{"index":0,"delta":{"content":"{\"category\": \""},"logprobs":{"content":[{"token":"{\"","logprob":0.0,"top_logprobs":[...]}, ...]}}]}
data: {"id":"...","choices":[{"index":0,"delta":{"content":"REFUND"},"logprobs":{"content":[{"token":"REFUND","logprob":-0.0943,"top_logprobs":[...]}]}}]}
...
data: {"id":"...","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}
data: {"id":"...","choices":[],"usage":{"prompt_tokens":512,"completion_tokens":61,"total_tokens":573}}
data: [DONE]
```

ข้อความเต็ม (`raw.text`) = ต่อ `delta.content` ทุก chunk · ต้องเป็น JSON 1 ก้อน ช่องเรียง `{"category": "...", "intent": "...", "reply": "..."}`

### 6.3 ความล้มเหลว (1 ครั้งของ G5)

| กรณี | ตัวอย่าง | บันทึก `error` |
|---|---|---|
| HTTP ไม่ใช่ 200 | 401 (key ผิด) · 500 (upstream) · 502/503/504 (NGINX หา upstream ไม่ได้) | `http_<code>` |
| timeout | ไม่ได้ `[DONE]` ภายใน **60 วินาที** นับจากส่งคำขอ | `timeout` |
| เชื่อมต่อไม่ได้ | ECONNREFUSED · DNS · reset ก่อนได้ header | `connect: <ข้อความ>` |
| สตรีมขาด | ได้ chunk แล้วแต่การเชื่อมต่อปิดก่อน `[DONE]` | `stream_broken` |
| แปลงไม่ได้ | ข้อความเต็มไม่เป็น JSON หรือไม่มี `category` · `intent` · `reply` ที่เป็น string | `unparseable_json` |

- ไฟล์โจทย์ระบุ "JSON แปลงไม่ได้ = `answer` เป็น `null` และรายการเป็น `ERROR` ตาม G5" · ระบบนับเป็นความพยายามที่ล้มเหลว 1 ครั้งแล้วลองซ้ำตาม G5 · ครบ 3 ครั้งยังแปลงไม่ได้ → `ERROR` และ `answer = null` (ด้วย `temperature = 0` ผลมักซ้ำ แต่ไม่เกิน 3 ครั้งเสมอ)
- `category` ที่ไม่อยู่ใน 11 หมวด **ไม่ใช่** ความล้มเหลว · เก็บตามจริงแล้วเข้า R4 (`INVALID`)
- ทุกความพยายามบันทึก 1 แถวใน `ATTEMPTS` (`t_send` · `t_first` · `t_end` · `http_status` · `x_upstream` · `request_id` · `error`)

### 6.4 การแปลงคำตอบเป็น `answer`

1. ระหว่างสตรีม เก็บรายการ token ตามลำดับจาก `choices[0].logprobs.content[]` (`token` · `logprob`) และคำนวณตำแหน่งตัวอักษรสะสมของแต่ละ token ในข้อความเต็ม
2. จบสตรีม: ตัดข้อความเต็มจาก `{` ตัวแรกถึง `}` ตัวสุดท้าย แล้ว `JSON.parse` · ไม่ได้ → `unparseable_json`
3. หาช่วงตัวอักษรของ **ค่า** `category` ในข้อความเต็มด้วย regex `"category"\s*:\s*"([^"]*)"` (ไม่รวมเครื่องหมายคำพูด)
4. token ที่ประกอบเป็นค่าของช่องคำตอบหลัก = token ที่ช่วงตัวอักษรซ้อนกับช่วงของค่า `category` · เก็บใน `raw.logprobs` ตามลำดับ
5. `conf` = exp(Σ `logprob` ของ token ในข้อ 4) · `conf_pct` = ⌊`conf` × 100⌋ จำกัดในช่วง 0–100 · ไม่มี logprobs → `conf_pct = 0` และบันทึก `error_note`
6. `answer` = `{"category": upper(trim(category)), "intent": lower(trim(intent)), "conf_pct": conf_pct, "reply_len": codepoints(trim(reply))}`
7. `raw` = `{"text": ข้อความเต็ม, "logprobs": [...ข้อ 4], "completion_tokens": usage.completion_tokens}` (schema แทร็ก B ของโจทย์กลาง)

การนับ code point ใช้ `[...s].length` ไม่ใช้ `s.length` (UTF-16)

### 6.5 System prompt (ใช้ชุดเดียวทั้ง Baseline · โมเดลที่เทรน · Serving benchmark · ฉบับสุดท้ายเก็บใน `results/train/prompt.md`)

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

คำตอบเป้าหมายตอนเทรน = JSON เดียวกันนี้ โดย `reply` = `response` ของ Dataset ตัดเหลือไม่เกิน 300 ตัวอักษรแรก

### 6.6 NGINX

**โหมด GPU** (`hw/app/ai/serve/nginx.conf` · คัดลอกไปใช้จริงและเก็บสำเนาที่ `results/serving/nginx.conf` · **ไม่มีค่า API key ในไฟล์นี้**)

```nginx
map $http_authorization $hw_auth_ok {
    default 0;
    include /etc/nginx/hw_auth.map;   # บรรทัดเดียว: "Bearer <AI_API_KEY>" 1;  สร้างบนเครื่องเช่า ไม่ commit
}
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-34b-cy2t4i';

upstream triage {
    least_conn;
    server 127.0.0.1:8001 max_fails=1 fail_timeout=30s;   # กลุ่ม GPU 0
    server 127.0.0.1:8002 max_fails=1 fail_timeout=30s;   # กลุ่ม GPU 1
    keepalive 64;
}

server {
    listen 8080;
    client_max_body_size 32m;
    access_log /root/hw/results/serving/nginx_access.log hw;
    error_log  /root/hw/results/serving/nginx_error.log warn;
    add_header X-Request-Id $request_id always;
    add_header X-Upstream   $upstream_addr always;

    location / {
        if ($hw_auth_ok = 0) { return 401; }
        proxy_pass http://triage;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header X-Request-Id $request_id;
        proxy_buffering off;
        proxy_cache off;
        proxy_connect_timeout 2s;
        proxy_read_timeout 90s;
        proxy_next_upstream error timeout non_idempotent;
        proxy_next_upstream_tries 2;
    }
}
```

- `proxy_next_upstream` ไม่รวม `http_500` · NGINX ไม่ส่งซ้ำคำตอบ 500 ของ upstream (G5 นับที่ Dispatcher)
- ค่าที่ใช้จริง (`max_fails` · `fail_timeout` · `--max-num-seqs` · `--gpu-memory-utilization`) รายงานใน `SERVING.md` · เริ่มที่ค่าของบทเรียน `--max-num-seqs 256` · `--gpu-memory-utilization 0.90` · `max_fails=1 fail_timeout=30s`
- `nginx_c1.conf` · `nginx_c2.conf` มี upstream เดียว `127.0.0.1:8001`

**โหมดจำลอง** (`hw/app/nginx/nginx.conf.template` ใน image `nginx:1.27-alpine`) ใช้ `least_conn` · Failover · log_format เดียวกัน · ต่างกันที่:

```nginx
upstream triage {
    least_conn;
    server mock-ai-0:8001 max_fails=1 fail_timeout=10s;
    server mock-ai-1:8002 max_fails=1 fail_timeout=10s;
}
# access_log /var/log/hw/nginx_access.log hw;   → mount เป็น hw/app/logs/nginx_access.log
# map key: "Bearer ${AI_API_KEY}" 1;   แทนค่าตอนเริ่ม container ด้วย envsubst ของ image (แทนเฉพาะตัวแปรที่ตั้งไว้ จึงไม่แตะ $http_authorization)
```

`proxy_connect_timeout 2s` ทำให้เมื่อ `docker compose stop mock-ai-1` NGINX ข้ามไป `mock-ai-0` ภายในคำขอเดียวกัน (V16) · พอร์ต 8080 ของ nginx **ไม่ publish ออกเครื่อง** (web เรียกผ่าน network ของ compose)

## 7. Outbox และ Dispatcher (G3 · G4 · G5 · G6)

### 7.1 การรับชุด (`POST /api/batches`)

1. ตรวจสิทธิ์: ผู้ส่งงานเท่านั้น (G12) · ไม่ใช่ → 403
2. แยกบรรทัด: แปลง `\r\n` เป็น `\n` · ตัดบรรทัดว่างที่ **ท้ายสุด** ของช่องข้อความ (เกิดจากกด Enter บรรทัดสุดท้าย) · บรรทัดว่างที่อยู่ระหว่างบรรทัดอื่นยังนับและทำให้ผิด G2
3. **G1**: จำนวนบรรทัด 1–30 · **G3**: ถ้า `urgent` ต้อง ≤ 5 · **G2**: ทุกบรรทัด ข้อความลูกค้า (ตัดส่วนนำจำลองในโหมดจำลอง) ยาว 1–500 code point หลังตัดช่องว่างหัวท้าย · ผิดข้อใด → 400 `{"error": "<เหตุผลภาษาไทย>"}` ไม่บันทึกอะไร
4. เปิด transaction · `SELECT pg_advisory_xact_lock(4206)` (ทุกชุด ทั้งปกติและด่วน เพื่อให้ `batches.id` เรียงตามเวลาที่รับจริง)
5. **G6** (ชุดปกติเท่านั้น): `P = SELECT count(*) FROM items WHERE urgent = false AND status IN ('QUEUED','PROCESSING')` · ถ้า `P + n > 200` → ROLLBACK · 429 + `Retry-After: max(60, ceil((P + n − 200) / 8) × 60)` + ข้อความ "คิวเต็ม ลองใหม่อีก X นาที"
6. INSERT `batches` + `items` (สถานะ `QUEUED` · `received_at = now()` · `idx` 1…n) · COMMIT · 201 `{"batch_id", "items": n}`

การนับ P และการ INSERT อยู่ภายใต้ lock เดียวกัน คำขอพร้อมกัน 2 ชุดจึงไม่ทำให้เกิน 200

### 7.2 การหยิบ (G4)

Dispatcher มี slot ทำงานพร้อมกัน `DISPATCH_CONCURRENCY` (ค่าเริ่มต้น 8) · slot ที่ว่างเรียก `pickNext()`:

```sql
BEGIN;
SELECT paused, consecutive_urgent FROM dispatcher_state WHERE id = 1 FOR UPDATE;   -- คิวการหยิบทีละครั้ง
-- paused = true → COMMIT แล้วไม่หยิบ
SELECT EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = false) AS has_normal,
       EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = true)  AS has_urgent;
-- want_urgent = has_urgent AND NOT (consecutive_urgent >= 4 AND has_normal)
SELECT i.id FROM items i JOIN batches b ON b.id = i.batch_id
 WHERE i.status = 'QUEUED' AND i.urgent = :want_urgent
 ORDER BY b.id, i.idx
 LIMIT 1 FOR UPDATE OF i SKIP LOCKED;
UPDATE items SET status = 'PROCESSING', picked_at = now(),
       seq = COALESCE(seq, nextval('item_seq'))
 WHERE id = :id;
UPDATE dispatcher_state
   SET consecutive_urgent = CASE WHEN :want_urgent THEN consecutive_urgent + 1 ELSE 0 END
 WHERE id = 1;
COMMIT;
```

- ล็อกแถว `dispatcher_state` ทำให้ `seq` เรียงตามลำดับการหยิบจริง · `SKIP LOCKED` กันแถวที่ slot อื่นกำลังแตะ
- ตัวนับ `consecutive_urgent` อยู่ในฐานข้อมูล ไม่หายเมื่อ restart
- เมื่อไม่มีงานปกติรอ ตัวนับเพิ่มได้ไม่จำกัด · พองานปกติเข้ามาและตัวนับ ≥ 4 รายการถัดไปเป็นงานปกติทันที
- ตัวอย่าง V9 (หยุด → ปกติ 10 · ด่วน 5 + 5 → เปิด): ลำดับ `seq` = ด่วน 1–4 · ปกติ 1 · ด่วน 5–8 · ปกติ 2 · ด่วน 9–10 · ปกติ 3–10 → ด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3
- ไม่มีงาน → slot รอ 200 ms หรือจนได้ `NOTIFY outbox` จากการรับชุดใหม่

### 7.3 การส่งและลองซ้ำ (G5)

```text
for attempt in 1..3:
    attempts = attempt  (UPDATE items)
    result = sendStream(item, attempt)          # ตาม 6.1–6.4 · timeout 60 s ถึง [DONE]
    record ATTEMPTS row, update UPSTREAM_STATS (7.5)
    if result.ok: finalize(item, result); return
    if attempt < 3: sleep(500 ms × attempt)     # รายการยังเป็น PROCESSING และใช้ seq เดิม
status = ERROR, system_status = ERROR, answer = null, error = last error
```

- ไม่มีครั้งที่ 4 · `data-attempts` ≤ 3 · การลองซ้ำไม่ผ่าน `pickNext()` จึงไม่กระทบลำดับ G4
- `finalize`: คิด `status = decide(L, answer)` (ข้อ 7.4) · เขียน `status` และ `system_status` · `raw` · `answer` · `ttft_ms` · `finished_at` · ปล่อย event `final`
- Dispatcher เริ่มต้น: รายการที่ค้าง `PROCESSING` จากการ restart ถูกคืนเป็น `QUEUED` โดยคง `seq` และ `attempts` เดิม

### 7.4 Rule engine (R1–R4 · G7)

```ts
const CATEGORIES = new Set(['ACCOUNT','ORDER','REFUND','CONTACT','INVOICE','PAYMENT',
                            'FEEDBACK','DELIVERY','SHIPPING','SUBSCRIPTION','CANCEL'])
const MONEY = new Set(['CANCEL','REFUND','PAYMENT'])
const RANK = { OK: 0, WARN: 1, ALERT: 2, INVALID: 3 }

function decide(L: number, a: Answer): Status {
  const hits: Status[] = ['OK']
  if (L < 5 || !CATEGORIES.has(a.category)) hits.push('INVALID')          // R4
  if (MONEY.has(a.category)) hits.push(a.conf_pct >= 75 ? 'ALERT' : 'WARN') // R1
  else if (CATEGORIES.has(a.category) && a.conf_pct < 60) hits.push('WARN') // R2
  if (a.reply_len < 20) hits.push('WARN')                                   // R3
  return hits.reduce((x, y) => (RANK[y] > RANK[x] ? y : x))                 // G7
}
```

ทุกรายการถูกส่งไปประมวลผลแม้ L < 5 (สถานะคิดหลังได้คำตอบ) · ถ้าส่งไม่สำเร็จครบ 3 ครั้งได้ `ERROR` · `BUG_MODE` อ่านใน `lib/rules.ts` และ `app/api/batches` (รายละเอียดอยู่ใน `BUGS-SECRET.md`)

### 7.5 สถิติ upstream (หน้า `/telemetry`)

- `X-Upstream` อาจมีหลายที่อยู่คั่นด้วย `, ` เมื่อ NGINX ลองซ้ำ: ทุกที่อยู่ยกเว้นตัวสุดท้าย → `last_result = fail` · `last_fail_at = now()`
- ที่อยู่สุดท้าย: HTTP 200 และจบสตรีม → `count + 1` · `last_ok_at = now()` · `last_result = ok` · อย่างอื่น → `fail`
- `data-state = down` เมื่อ `last_result = fail` **หรือ** (`last_ok_at` เก่ากว่า 30 วินาที **และ** มี upstream อื่นที่ `last_ok_at` อยู่ใน 30 วินาทีล่าสุด) · นอกนั้น `up`

### 7.6 SSE จากเว็บถึงเบราว์เซอร์

- Dispatcher ส่ง delta ของ `delta.content` ไป `EventEmitter` ช่อง `item:<id>` และต่อท้าย `items.reply_draft` (ส่วน `reply` ที่ถอดจาก JSON แบบทีละตัวอักษร รองรับ `\"` `\\` `\n` `\uXXXX`)
- `GET /api/items/<id>/stream` (`text/event-stream` · ตรวจสิทธิ์เหมือนหน้าผล): ส่ง `snapshot` (`reply_draft` ปัจจุบัน · `status` · `ttft_ms`) แล้วตามด้วย `delta` · `ttft` · `final` · ปิดหลัง `final`
- `ttft_ms` = `t_first − t_send` ของความพยายามที่สำเร็จ (chunk แรกที่มี `delta.content` ไม่ว่าง) เป็นจำนวนเต็มมิลลิวินาที
- เบราว์เซอร์ใช้ `EventSource` ต่อข้อความใน `reply-draft` และตั้ง `data-ttft-ms` เมื่อได้ `ttft`

## 8. ตัวประมวลผลจำลอง (`mock-ai-0` · `mock-ai-1`)

| เรื่อง | พฤติกรรม |
|---|---|
| endpoint | `POST /v1/chat/completions` แบบเดียวกับ 6.1 · `GET /health` |
| อ่านข้อมูล | `messages[-1].content` · regex `^\[\[([A-Z_]+):(\d{1,3}):(\d{1,4})\]\] ` · ไม่ตรง → `ORDER` · 90 · 120 |
| intent | เจตนาแรกของหมวดตามตารางหัวข้อ 2 ของโจทย์ (เช่น `REFUND` → `check_refund_policy` · `ORDER` → `cancel_order`) · หมวดนอก 11 หมวด → `unknown` |
| `poison` | ข้อความมีคำว่า `poison` → HTTP 500 ทุกครั้ง |
| `fail2` | ข้อความมีคำว่า `fail2` และ `X-Attempt` ≤ 2 → HTTP 500 · ครั้งที่ 3 ตอบปกติ (ไม่เก็บ state ใน container จึงถูกต้องไม่ว่า NGINX ส่งไป mock ตัวไหน) |
| เวลา | รอ `MOCK_DELAY_MS` (ค่าเริ่มต้น 200) ก่อน chunk แรก |
| สตรีม | chunk: `{"category": "` → `<CATEGORY>` → `", "intent": "` → `<intent>` → `", "reply": "` → ตัวอักษร `x` จำนวน `reply_len` ตัว แบ่ง chunk ละ 10 ตัวอักษร ห่างกัน 100 ms → `"}` → `finish_reason: stop` → usage → `[DONE]` |
| logprobs | token ของค่า `category` เป็น token เดียว `logprob = ln((conf + 0.5) ÷ 100)` เมื่อ `conf` < 100 และ `0.0` เมื่อ `conf` = 100 → ⌊exp(logprob) × 100⌋ = `conf` พอดีทุกค่า 0–100 · token อื่น `logprob = 0.0` |
| usage | `completion_tokens` = จำนวน chunk ที่มีข้อความ |

ตัวอย่าง `[[REFUND:75:120]] refund please` → `REFUND` · `check_refund_policy` · `conf_pct` 75 · `reply_len` 120 → `ALERT` · ใช้เวลาประมาณ 0.2 + 1.2 วินาที

## 9. ข้อกำหนดของเว็บเพื่อการตรวจ

ชุดทดสอบ Playwright ของผู้สอนรันกับเว็บโหมดจำลองใน GitHub Actions · เว็บต้องทำตามทุกข้อ

### 9.1 การเปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

- หลังคำสั่งที่ 3 จบ `GET http://127.0.0.1:3430/api/health` ต้องตอบ 200 `{"status":"ok"}` ภายใน **600 วินาที** โดยไม่ต้องแก้ไฟล์ใด
- `.env.example`:

```dotenv
AI_MODE=mock
AI_BASE_URL=http://nginx:8080
AI_API_KEY=mock-only-not-a-secret
AI_MODEL=triage
ENABLE_TEST_API=1
TEST_KEY=hw-test-key
BUG_MODE=0
MOCK_DELAY_MS=200
STUDENT_TAG=hw-34b-cy2t4i
DATABASE_URL=postgres://hw:hw@db:5432/hw
SESSION_SECRET=dev-only-session-secret-change-in-gpu-mode
DISPATCH_CONCURRENCY=8
VAST_INSTANCE_ID=
```

- service ใน `docker-compose.yml` ชื่อ `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1` · `web` publish `3430:3430` · `db` มี healthcheck และ `web` รอ `db` healthy · `web` mount `../../.git` แบบอ่านอย่างเดียวเพื่ออ่านรหัส commit แบบสั้น (อ่านไฟล์ `HEAD` และ ref โดยไม่ต้องมี git ใน image)
- NGINX ของโหมดจำลองใช้ `least_conn` + Failover และ log_format `hw` เขียนล็อกที่ `hw/app/logs/nginx_access.log` (mount ออกนอก container)
- ชุดขนาด 30 รายการต้องได้สถานะสุดท้ายครบภายใน 60 วินาที (8 slot · ~1.4 วินาทีต่อรายการ → ~6 วินาที)
- ผู้ใช้ทดสอบถูกสร้างตอนเริ่ม web เมื่อ `AI_MODE=mock` เท่านั้น

### 9.2 บัญชีทดสอบ

รหัสผ่านทุกบัญชี `Hw-test-pass` (โหมดจำลองเท่านั้น)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน |
|---|---|---|
| `staff1` | ผู้ส่งงาน · เจ้าหน้าที่ทีมอีเมล | `U1` |
| `staff2` | ผู้ส่งงาน · เจ้าหน้าที่ทีมแชต | `U2` |
| `reviewer1` | ผู้ตรวจทาน · หัวหน้ากะ | ทุกหน่วยงาน |
| `admin1` | ผู้ดูแลระบบ · เจ้าหน้าที่ไอที | — |

### 9.3 ตัวประมวลผลจำลองและ API สำหรับทดสอบ

- `mock-ai-0` และ `mock-ai-1` ใช้ API contract เดียวกับฝั่ง GPU (หัวข้อ 6) · ผลมาจากส่วนนำ `[[<CATEGORY>:<conf_pct>:<reply_len>]]` (หัวข้อ 8) · ใช้เวลา `MOCK_DELAY_MS` ต่อรายการ
- ข้อความมีคำว่า `poison` → 500 ทุกครั้ง · `fail2` → 500 ใน 2 ครั้งแรก แล้วปกติในครั้งที่ 3
- API ทดสอบ (เปิดเมื่อ `ENABLE_TEST_API=1` · ต้องมี header `X-Test-Key: hw-test-key` · ไม่ตรงได้ 403 · ปิดอยู่ได้ 404)

| API | ผล |
|---|---|
| `POST /api/test/reset` | ลบ `items` · `batches` · `attempts` · `overrides` · `upstream_stats` คงบัญชีผู้ใช้ · `paused = false` · `consecutive_urgent = 0` · `item_seq` เริ่มที่ 1 ใหม่ · ล้าง stream ในหน่วยความจำ |
| `POST /api/test/dispatcher` body `{"paused": true}` หรือ `{"paused": false}` | หยุดหรือเปิดการหยิบของ Dispatcher (รายการที่กำลังส่งอยู่ทำต่อจนจบ) |

### 9.4 หน้าเว็บและ data-testid

| หน้า | เส้นทาง | สิทธิ์ | `data-testid` |
|---|---|---|---|
| เข้าสู่ระบบ | `/login` | ทุกคน | `login-username` · `login-password` · `login-submit` · `login-error` |
| ส่งงาน | `/submit` | ผู้ส่งงาน | `submit-text` (textarea 1 บรรทัดต่อ 1 ข้อความ) · `submit-urgent` (checkbox) · `submit-send` · `submit-error` |
| ผล | `/results` | ผู้ส่งงาน (หน่วยงานตัวเอง) · ผู้ตรวจทาน (ทุกหน่วยงาน) | `result-row` (1 แถวต่อ 1 รายการ) · `results-filter` (select: ทั้งหมด `ALERT` `WARN` · FR-24) · ในแถวมีปุ่ม `override-open` (เฉพาะผู้ตรวจทาน) และลิงก์ไปหน้ารายละเอียด |
| แก้ผล | กล่องโต้ตอบบน `/results` และ `/items/<id>` | ผู้ตรวจทาน | `override-status` (select: `OK` `WARN` `ALERT` `INVALID`) · `override-reason` · `override-submit` · `override-error` |
| รายละเอียดรายการ | `/items/<id>` | เหมือนหน้าผล | `reply-draft` (ข้อความคำตอบร่างที่เพิ่มขึ้นระหว่างสตรีม · มี `data-ttft-ms` จำนวนเต็ม) · ประวัติการแก้ผล |
| รายงานรายวัน | `/report` | ผู้ตรวจทาน | `report-date` (input type=date) · `report-row` (1 แถวต่อ 1 หน่วยงาน) · `report-export-csv` |
| สถานะระบบ | `/telemetry` | ผู้ดูแลระบบ | `telemetry-pending` (P) · `upstream-row` (1 แถวต่อ 1 upstream) |
| ทุกหน้า | — | — | `build-stamp` ท้ายหน้า: `STUDENT_TAG` · `AI_MODE` · รหัส commit แบบสั้น · เวลา UTC ของเซิร์ฟเวอร์ (โหมด GPU เพิ่ม `VAST_INSTANCE_ID`) |

| องค์ประกอบ | แอตทริบิวต์ |
|---|---|
| `result-row` | `data-item` (ลำดับของข้อความในชุด เริ่มที่ 1) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` · `data-original-status` (ป้ายที่ระบบคิด · ว่างจนกว่าจะได้สถานะสุดท้าย) · `data-seq` (ว่างเมื่อยังไม่ถูกหยิบ) · `data-attempts` (0–3) · `data-upstream` · `data-request-id` |
| `report-row` | `data-unit` · `data-ok-rate` (เช่น `90.0` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` (ค่าเดียวกับ `X-Upstream`) · `data-state` (`up`/`down` ตาม 7.5) · `data-count` (จำนวนคำตอบที่ได้จาก upstream นี้ตั้งแต่ reset) |
| `reply-draft` | `data-ttft-ms` (จำนวนเต็ม > 0 เมื่อได้ chunk แรก) |

- `/results` แสดงทุกรายการที่มีสิทธิ์เห็นในหน้าเดียว ไม่แบ่งหน้า (อย่างน้อย 300 แถว) ใหม่อยู่บน · อัปเดตสถานะด้วยการดึง `GET /api/items` ทุก 1 วินาที
- `/report` เปิดมาเป็นวันนี้ตาม Asia/Bangkok · `total` = `OK` + `WARN` + `ALERT` + `INVALID` + `ERROR`
- คำขอที่ถูกปฏิเสธแสดงข้อความใน `submit-error` หรือ `override-error` และไม่บันทึกรายการใดในชุดนั้น · G6 ตอบ 429 พร้อม `Retry-After` ที่ `POST /api/batches`
- ผู้ใช้ที่ไม่มีสิทธิ์เข้าหน้าใด ถูกพากลับ `/login` (ยังไม่ล็อกอิน) หรือได้ 403 (ล็อกอินแล้ว) · API ตอบ 401/403

API ของเว็บ

| เมธอด · เส้นทาง | ใช้ทำอะไร |
|---|---|
| `POST /api/login` · `POST /api/logout` | session |
| `POST /api/batches` | ส่งชุด (`{"lines": [...], "urgent": bool}` หรือ `{"text": "...", "urgent": bool}`) |
| `GET /api/items` | รายการที่มีสิทธิ์เห็น ใหม่อยู่บน |
| `GET /api/items/<id>` · `GET /api/items/<id>/stream` | รายละเอียด · SSE |
| `POST /api/items/<id>/override` | `{"status", "reason"}` → 200 · 400 (เหตุผลสั้น) · 403 · 409 (ยังไม่มีสถานะสุดท้ายหรือเป็น `ERROR`) |
| `POST /api/items/<id>/resubmit` | ส่งรายการ `ERROR` ใหม่ (FR-16) |
| `GET /api/report?date=YYYY-MM-DD` · `GET /api/report.csv?date=YYYY-MM-DD` | รายงาน · CSV (G11) |
| `GET /api/telemetry` | P และสถิติ upstream |
| `GET /api/health` | `{"status":"ok"}` |

### 9.5 สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V · 22 คะแนน)

| รหัส | ทดสอบอะไร (ข้อมูลของ SupportTriage) | กติกา | คะแนน |
|---|---|---|---|
| V1 | เปิดระบบได้ · `/api/health` · ล็อกอินครบ 4 บัญชี · รหัสผิดเข้าไม่ได้ · `[[ORDER:90:120]] where is it` ได้ `OK` | — | 1 |
| V2 | `[[REFUND:74/75/76:120]] refund please` → `WARN` / `ALERT` / `ALERT` | R1 | 2 |
| V3 | `[[ORDER:59/60/61:120]] where is it` → `WARN` / `OK` / `OK` | R2 | 2 |
| V4 | `[[ORDER:90:19/20/21]] where is it` → `WARN` / `OK` / `OK` | R3 | 2 |
| V5 | `help` / `helps` / `help!!` → `INVALID` / `OK` / `OK` | R4 | 2 |
| V6 | `[[PAYMENT:90:10]] card declined` → `ALERT` · `[[REFUND:90:120]] hi` → `INVALID` | G7 | 1 |
| V7 | ชุด 30 รับ · 31 ปฏิเสธ · ข้อความ 500 รับ · 501 ปฏิเสธ | G1 · G2 | 1 |
| V8 | ชุดด่วน 5 รับ · 6 ปฏิเสธ · `data-urgent` ถูก | G3 | 1 |
| V9 | หยุด Dispatcher → ปกติ 10 · ด่วน 5 + 5 → เปิด → `data-seq` ไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ และด่วนทุกรายการก่อนปกติรายการที่ 3 | G4 | 1 |
| V10 | `fail2` ได้ผลปกติ `data-attempts` = 3 · `poison` ได้ `ERROR` `data-attempts` = 3 · รายการอื่นในชุดได้ผลครบ | G5 | 1 |
| V11 | หยุด Dispatcher → ค้าง 200 รับ · รายการที่ 201 ได้ 429 + `Retry-After: 60` · ชุดด่วนยังรับ | G6 | 1 |
| V12 | การแก้ผล: สิทธิ์ · เหตุผล 9 · 10 · 11 ตัวอักษร · `data-original-status` ยังอยู่ | G8 | 1 |
| V13 | อัตราปกติและสีแดงที่ 59.9 · 60.0 · 60.1 · ไม่นับ `INVALID` · เปลี่ยนตามการแก้ผล (1) · CSV คอลัมน์ถูกและตัวเลขตรงกับ `report-row` (1) | G9 · G10 · G11 | 2 |
| V14 | `staff2` ไม่เห็นรายการของ `U1` · `admin1` ส่งงานและแก้ผลไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ | G12 | 1 |
| V15 | ส่ง 30 รายการ → `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ และ `nginx_access.log` มี upstream 2 ที่อยู่ | — | 1 |
| V16 | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 รายการ → สถานะสุดท้ายไม่ใช่ `ERROR` ครบ 20 | — | 1 |
| V17 | เปิดเว็บด้วย `BUG_MODE=1` แล้วชุดทดสอบไม่ผ่านอย่างน้อย 3 กติกา (ในกลุ่ม R1–R4 และ G3–G6) | — | 1 |

TC-SSE-1 (Test Case ขั้นต่ำของข้อ): เปิด `/items/<id>` ของ `[[ORDER:90:120]] where is it` ระหว่างประมวลผล → ข้อความใน `reply-draft` ยาวขึ้นอย่างน้อย 3 ครั้งก่อนสถานะสุดท้าย (mock ส่ง 12 chunk ห่าง 100 ms) · `data-ttft-ms` เป็นจำนวนเต็ม > 0

## 10. รายงาน

```sql
SELECT unit,
       count(*) FILTER (WHERE status IN ('OK','WARN','ALERT','INVALID','ERROR')) AS total,
       count(*) FILTER (WHERE status = 'OK')      AS ok,
       count(*) FILTER (WHERE status = 'WARN')    AS warn,
       count(*) FILTER (WHERE status = 'ALERT')   AS alert,
       count(*) FILTER (WHERE status = 'INVALID') AS invalid,
       count(*) FILTER (WHERE status = 'ERROR')   AS error
  FROM items
 WHERE (received_at AT TIME ZONE 'Asia/Bangkok')::date = $1
 GROUP BY unit;
```

- แสดงแถวของ `U1` และ `U2` เสมอ (ค่า 0 เมื่อไม่มีรายการ)
- `ok_rate`: D = ok + warn + alert · D = 0 → `NA` · ไม่งั้น `tenths = floor((2000 × ok + D) / (2 × D))` แสดง `tenths / 10` ทศนิยม 1 ตำแหน่ง (ปัดครึ่งขึ้นด้วยจำนวนเต็ม)
- `data-alert = red` เมื่อ `tenths < 600` · `NA` → `none`
- `status` คือสถานะหลังการแก้ผล

## 11. ความปลอดภัยและความเป็นส่วนตัว

| เรื่อง | วิธี |
|---|---|
| API key | `AI_API_KEY` อยู่ใน `.env` (ไม่ commit) อ่านเฉพาะฝั่งเซิร์ฟเวอร์ · ไม่ขึ้นต้นด้วย `NEXT_PUBLIC_` · NGINX อ่าน key จากไฟล์ `hw_auth.map` ที่สร้างบนเครื่องเช่า ไม่อยู่ใน `nginx.conf` ที่ commit |
| ข้อความลูกค้า | ส่งไป `AI_BASE_URL` เท่านั้น · upstream ทุกตัวของ NGINX เป็น `127.0.0.1` · ไม่มี SDK หรือ telemetry ภายนอกในเว็บ · หน้า `/telemetry` ไม่แสดงข้อความ |
| รหัสผ่าน | bcrypt · บัญชีทดสอบสร้างเฉพาะ `AI_MODE=mock` |
| Session | cookie `HttpOnly` เซ็นด้วย `SESSION_SECRET` · ตรวจบทบาททั้งใน middleware ของหน้าและใน API ทุกตัว |
| Input | ตรวจ G1–G3 ฝั่งเซิร์ฟเวอร์เสมอ (ไม่เชื่อฝั่งเบราว์เซอร์) · SQL ใช้ parameter ทุกคำสั่ง · React escape ข้อความลูกค้าตอนแสดง |
| CSV | ค่าที่ขึ้นต้นด้วย `=` `+` `-` `@` ไม่มีใน CSV นี้ (มีแต่วันที่ หน่วยงาน และตัวเลข) |
