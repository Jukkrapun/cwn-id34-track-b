# REPORT · supporttriage

**run:** `supporttriage-20261218-132153` · `/workspace/.agent-team/supporttriage-20261218-132153` · โจทย์: สร้างระบบ SupportTriage (แทร็ก B ข้อ 5 · ป้ายเครื่อง hw-34b-cy2t4i · nonce cy2t4i7na6m0 · SEED 200011650) ครบ: เว็บ Next.js + PostgreSQL Outbox + Dispatcher แบบสตรีม + SSE ถึงเบราว์เซอร์ + โหมดจำลอง NGINX/mock-ai พอร์ต 3430 ตาม /workspace/cwn34b/hw/docs/DESIGN.md และชุด AI: แบ่งข้อมูล + เทรน Qwen3-4B-Instruct-2507 QLoRA ไม่เกิน 60 นาที, vLLM 1 replica ต่อ GPU (8001 / 8002) + NGINX c1/c2/c3, สคริปต์วัดชุดลับ/loadgen แบบสตรีม/failover และ Live Training Dashboard · โครงไฟล์ใน app/ = hw/app/ ของ repository ที่ส่ง

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **B01** | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 2.01 | 3.53 | 35,514 | 1 | ok | ✅ docker-compose.yml |
| B02 | 🖼️ image | cyolo1(ทำ) | cyolo1(ทำ) | 1.23 | 1.10 | 9,937 | 1 | ok | ✅ web/public/logo.png |
| **B03** | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 5.03 | 2.25 | 40,245 | 1 | ok | ✅ web/db/schema.sql |
| B04 | 🔍 review | yolo1(ทำ), cyolo1(ตรวจ) | yolo1(ทำ), cyolo1(ตรวจ) | 3.93 | 5.05 | 172,306 | 2 | ok | ✅ web/lib/rules.ts |
| B05 | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 5.03 | 4.05 | 52,198 | 1 | ok | ✅ nginx/nginx.conf |
| B06 | 🔍 review | yolo1(ทำ), cyolo1(ตรวจ) | yolo1(ทำ), cyolo1(ตรวจ), yolo2(ทำ) | 7.86 | 6.13 | 506,518 | 4 | ok | ✅ web/dispatcher/index.ts |
| **B07** | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ) | 8.18 | 10.80 | 199,828 | 1 | ok | ✅ web/app/api/submit/route.ts |
| **B08** | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ) | 8.18 | 7.13 | 151,790 | 1 | ok | ✅ web/app/results/page.tsx |
| B09 | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ), yolo2(ทำ) | 8.18 | 11.53 | 554,279 | 2 | ok | ✅ ai/train/train.py |
| B10 | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 5.03 | 3.83 | 54,798 | 1 | ok | ✅ ai/serve/cluster.sh |
| B11 | 🧠 yolo | yolo1(ทำ) | yolo2(ทำ) | 4.09 | 22.30 | 383,091 | 1 | ok | ✅ ai/loadgen/loadgen.py |
| **B12** | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 5.03 | 8.13 | 136,824 | 1 | ok | ✅ TEST.md |

- tokens รวมของบล็อก **2,297,328** = ผลรวมจาก ledger ของ run (17 การเรียก) **2,297,328** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 0 ครั้ง · 0 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 28.4 นาที · จริง 102.5 นาที
- บล็อกเสร็จ 12/12

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- B06: แผน yolo1(ทำ), cyolo1(ตรวจ) → จริง yolo1(ทำ), cyolo1(ตรวจ), yolo2(ทำ)
- B09: แผน yolo1(ทำ) → จริง yolo1(ทำ), yolo2(ทำ)
- B11: แผน yolo1(ทำ) → จริง yolo2(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)
- event worker_stop:  → โควตา 80% ≥ เกณฑ์ 80%
- event worker_switch: B11 yolo1→ บัญชี yolo1 หยุดรับงาน: โควตา 80% ≥ เกณฑ์ 80%

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"cyolo": 0.2642, "image": 0.1467, "review": 0.2057, "yolo": 0.5916}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น

## บล็อกที่คลาดจากแผนมากที่สุดและเหตุผล (เขียนโดย session หลัก)

> run นี้มี 2 รอบ: รอบแรก 13:21–13:52 อยู่ใน `run.log` และรอบ `--resume` 14:22–15:05 อยู่ใน `run-resume.log` เวลารวม 102.5 นาทีนับช่วงรอโควตา 30 นาทีระหว่าง 2 รอบด้วย
> ส่วน `PLAN.md` (แผนที่เสนอก่อนรัน พร้อมข้อ 7–8) ยังเป็นฉบับเดิม แผนที่ใช้รันจริงหลังปรับด้วย k ของแทร็ก A อยู่ใน `PLAN-run.md`

**B11 eval/loadgen/failover/dashboard: แผน 4.09 นาที จริง 22.30 นาที (×5.5) คลาดมากที่สุด**
- งานจริงมี 4 ส่วนและต้องมี mock vLLM แบบ SSE ไว้ทดสอบเอง แต่ประเมินเป็นบล็อก M งานเดียว
- ค่า k ของสกิล yolo (0.33) มาจากแทร็ก A ซึ่งงาน loadgen ไม่มีสตรีม จึงประเมินต่ำไป
- รอบแรกยังถูกย้ายออกจาก yolo1 เพราะโควตา session ถึง 80% จึงไปรอทำในรอบ resume

**B09 train pipeline: แผน 8.18 นาที**
- รอบแรกหมดเวลา 1,500 วินาที ทั้งที่เขียนไฟล์ครบแล้ว (ออกมาแค่ 683 tokens) เพราะคำสั่ง dry-run เปิด `mock_vllm.py` ค้างไว้จนไม่จบ
- รอบ resume บังคับให้ทุกคำสั่งมี `timeout 120` แล้วผ่านใน 11.5 นาที

**B06 Dispatcher**
- รอบแรกผู้ตรวจเจอบั๊กจริง 2 ข้อ:
  - restart แล้วส่ง X-Attempt 1,2,3,3 เกินเพดาน G5
  - บันทึกผลสำเร็จแยก transaction ทำให้รายการกลายเป็น ERROR
- พอต้องส่งกลับไปแก้ ไม่มีบัญชี Claude ที่โควตา < 80% (yolo1 89%, yolo2 94%)
- resume ตอน 14:22 หลัง yolo2 รีเซ็ต แก้แล้วผู้ตรวจอนุมัติในรอบแรก

**บทเรียนจากแทร็ก A ที่ใช้แล้วได้ผล**
- อนุญาตให้เขียนทั้งโฟลเดอร์ บล็อก B07/B08 จึงทำ API และหน้าเว็บครบในตัว ไม่ไปกองที่ B12 (B12 ใช้ 8.1 นาที เทียบกับ 11.5 นาทีในแทร็ก A)
- review 3 รอบ (B04 ผ่านรอบแรก)

**บทเรียนใหม่**
- โควตา session ของบัญชี Claude 2 บัญชีเป็นคอขวดจริง ไม่ใช่โควตารายสัปดาห์
- ทุกบล็อกที่ทดสอบด้วย server ต้องมี timeout ต่อคำสั่งและต้องปิด server ก่อนตอบ

**ตรวจซ้ำจาก repository โดย session หลัก (18 ธ.ค. 2026 15:10–15:20)**
- `docker compose -p supporttriage34 up -d --build` แล้ว `/api/health` ได้ HTTP 200 `{"status":"ok"}` และ `nginx -t` ผ่าน
- `npm run typecheck` ผ่าน · `npm test` 119 passed / 7 skipped (integration ที่ต้องใช้ฐานแยก)
- `scripts/smoke.sh` normal PASS:
  - SSE ระหว่าง PROCESSING ยาว 10→120 ตัวอักษร TTFT 229 ms
  - 30/30 ใน 5.83 วินาที (8001:15 / 8002:15)
- `scripts/smoke.sh` failover PASS: 20/20 ใน 5.01 วินาที
- แก้ 2 จุดให้รันจาก repo บน Windows/Compose รุ่นเก่าได้:
  - `nginx/nginx.conf.template` เป็น symlink → ให้ compose mount `nginx.conf` ตรง ๆ
  - `start --wait` → เปลี่ยนเป็นวนตรวจ health
