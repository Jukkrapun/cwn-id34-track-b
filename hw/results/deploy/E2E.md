# E2E · SupportTriage โหมด GPU (ขั้น C1) · `hw-34b-cy2t4i`

ส่งข้อความ 10 รายการแรกของ `ORDER` จากชุดวัดผลลับเป็น **ชุดเดียว** ผ่านหน้าเว็บจริงในโหมด `AI_MODE=gpu` → Dispatcher → NGINX บนเครื่องที่เช่า → vLLM + LoRA `trained` บน GPU 0 (`:8001`) และ GPU 1 (`:8002`) · บันทึกสดเป็น `hw/evidence/gif/gpu-e2e.gif`

| เรื่อง | ค่า |
|---|---|
| batch id | `1` |
| เวลารับชุด (UTC) | 2026-12-19T10:04:12.223Z |
| ผู้ส่ง | `staff1` ผ่าน `/submit` · Playwright วางข้อความ 10 บรรทัดตามลำดับ `ORDER` แล้วกด `submit-send` ครั้งเดียว · `POST /api/batches` → HTTP 201 |
| เครื่องที่เช่า | Vast instance `66757218` · 2 × RTX 4090 · NGINX แบบ c3 (`least_conn`) · upstream `127.0.0.1:8001` (GPU 0) และ `127.0.0.1:8002` (GPU 1) |
| ทางเชื่อม | เว็บ (`AI_BASE_URL=http://host.docker.internal:18080` · `AI_MODEL=trained`) → SSH tunnel → NGINX `:8080` บนเครื่องที่เช่า (API key อยู่ใน `hw/app/.env` ที่ไม่ commit) |
| `build-stamp` | `hw-34b-cy2t4i · gpu · 7f8fe57 · 2026-12-19T10:04:13Z · vast:66757218` |
| ผล | 10/10 ได้สถานะสุดท้าย · `ERROR` = 0 · ทุกรายการ `attempts=1` · ระหว่างรอเห็น `QUEUED` / `PROCESSING` → สถานะสุดท้าย · ใช้ทั้ง `:8001` (5) และ `:8002` (5) |
| GIF | `hw/evidence/gif/gpu-e2e.gif` (10 fps · กว้าง 960 px · 19.5 s · 2.69 MB) · วางข้อความและกดส่ง → `/results` แถวใหม่ `QUEUED`/`PROCESSING` → สถานะสุดท้าย → `/telemetry` · `build-stamp` อยู่มุมขวาล่างตลอด |
| ตรวจกับล็อก | `grep -c -F -f <request_id 10 ค่า> ~/hw/results/serving/nginx_access.log` บนเครื่องที่เช่า = **10** (ค่าละ 1 บรรทัด) · upstream ในล็อก: `127.0.0.1:8001` × 5 · `127.0.0.1:8002` × 5 |
| ที่มาของข้อมูลในตาราง | `GET /api/results` ของเว็บ (ตรงกับ `data-request-id` · `data-upstream` · `data-status` ของแถวในหน้า `/results` · ค่าจาก header `X-Request-Id` / `X-Upstream` ที่ Dispatcher ได้จาก NGINX) |

## ผลรายข้อความ (เรียงตามลำดับที่ส่ง)

ไม่แสดงข้อความลูกค้า (ข้อมูลชุดวัดผลลับ)

| # | สถานะ | category | intent | seq | attempts | `request_id` | `x_upstream` | TTFT ms |
|---|---|---|---|---|---|---|---|---|
| 1 | `OK` | `ORDER` | `cancel_order` | 1 | 1 | `9da398b786918f1891fa71633da5cbf8` | `127.0.0.1:8002` | 758 |
| 2 | `OK` | `INVOICE` | `check_invoice` | 2 | 1 | `1d379a42820c7e918bca15fe43cc364f` | `127.0.0.1:8001` | 742 |
| 3 | `OK` | `SUBSCRIPTION` | `newsletter_subscription` | 3 | 1 | `358bcec6edcf31ccf3586037de7dc06b` | `127.0.0.1:8001` | 855 |
| 4 | `OK` | `FEEDBACK` | `review` | 4 | 1 | `0b3cac2e9d3d639aec86b3e9f5a9f482` | `127.0.0.1:8002` | 817 |
| 5 | `OK` | `FEEDBACK` | `review` | 5 | 1 | `297c03e2cc9cf1dd4b7193af88500f8c` | `127.0.0.1:8002` | 768 |
| 6 | `OK` | `CONTACT` | `contact_human_agent` | 6 | 1 | `e7d00f972918090e5d835efb975c661d` | `127.0.0.1:8001` | 763 |
| 7 | `ALERT` | `PAYMENT` | `check_payment_methods` | 7 | 1 | `942e82247853d75153746a1bdf51a800` | `127.0.0.1:8001` | 839 |
| 8 | `OK` | `ORDER` | `place_order` | 8 | 1 | `9be23d191107cfff88da4f40a2a23d63` | `127.0.0.1:8002` | 801 |
| 9 | `OK` | `SUBSCRIPTION` | `newsletter_subscription` | 9 | 1 | `afa7a9abda67e799bab89c569950584d` | `127.0.0.1:8002` | 373 |
| 10 | `ALERT` | `REFUND` | `get_refund` | 10 | 1 | `1f08c8d4676a04c87d909e7928be2323` | `127.0.0.1:8001` | 255 |

## `/telemetry` หลังชุดนี้เสร็จ (มุมมอง `admin1`)

`telemetry-pending` = 0

| upstream | `data-state` | `data-count` |
|---|---|---|
| `127.0.0.1:8001` | `up` | 5 |
| `127.0.0.1:8002` | `up` | 5 |

ทั้ง 2 กลุ่ม GPU `up` · ข้อความ 10 รายการนี้ถูกส่งเข้าโมเดลมาแล้ว 1 ครั้งในขั้น C2 (`eval_hidden.py` · ส่งตรงไป NGINX ไม่ผ่านเว็บ) ตามที่โจทย์กำหนด C1 = 10 รายการแรกของ `ORDER` ผ่านเว็บ
