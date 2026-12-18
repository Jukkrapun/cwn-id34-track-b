# PLAN · supporttriage

**โจทย์:** สร้างระบบ SupportTriage (แทร็ก B ข้อ 5 · ป้ายเครื่อง hw-34b-cy2t4i · nonce cy2t4i7na6m0 · SEED 200011650) ครบ: เว็บ Next.js + PostgreSQL Outbox + Dispatcher แบบสตรีม + SSE ถึงเบราว์เซอร์ + โหมดจำลอง NGINX/mock-ai พอร์ต 3430 ตาม /workspace/cwn34b/hw/docs/DESIGN.md และชุด AI: แบ่งข้อมูล + เทรน Qwen3-4B-Instruct-2507 QLoRA ไม่เกิน 60 นาที, vLLM 1 replica ต่อ GPU (8001 / 8002) + NGINX c1/c2/c3, สคริปต์วัดชุดลับ/loadgen แบบสตรีม/failover และ Live Training Dashboard · โครงไฟล์ใน app/ = hw/app/ ของ repository ที่ส่ง

วางแผนเมื่อ 18/12/2026 13:21 · MAX_AGENTS 6 · บัญชี cyolo1, yolo1, yolo2 · ตัวปรับเวลา k {"cyolo": 0.2683, "image": 0.1644, "review": 0.2167, "yolo": 0.3272, "*": 0.2754}

> แผนนี้ยังไม่ได้รันจริง — KC-QUEST เลือกบัญชีจากโควตา แล้วจำลองเวลาตาม dependency

## 1) โควตาของแต่ละบัญชี

| บัญชี | แพลน | ใช้ไป 5 ชม. | ใช้ไปสัปดาห์ | headroom | รีเซ็ต/หมดอายุ (ชม.) | U | slot | ที่มา |
|---|---|---|---|---|---|---|---|---|
| cyolo1 | plus | 2% | 12% | **88%** | 131.9 | 0.154 | 3 | team.py quota |
| yolo1 | default | 0% | 69% | **31%** | 23.6 | 0.504 | 3 | team.py quota |
| yolo2 | default | 94% | 64% | **6%** | 73.6 | 0.246 | 1 | team.py quota |


## 2) DAG + สกิล + บัญชี

![DAG](dag.png)

**สายวิกฤต:** B01 → B03 → B07 → B08 → B12 · ยาว 9.6M tok

## 3) ตารางแจกงาน (เหตุผล KC-QUEST ทุกบล็อก)

| บล็อก | สกิล | ชื่อ | ขนาด · c | รอ | rank | บัญชี (บทบาท) | เริ่ม–จบ (นาที) | เหตุผล KC-QUEST |
|---|---|---|---|---|---|---|---|---|
| **B01** | ⚙️ cyolo | โครงโปรเจกต์ Docker Compose, .env.example และ Next.js scaffold | S · 0.6 | – | 9.6 | cyolo1 (ทำ) | 0.0–2.0 | ทำ: cyolo1 31.2 (U=0.154 F=0.002 S=0.964 S=0.7 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% |
| B02 | 🖼️ image | โลโก้ SupportTriage (PNG) | S · 0.6 | – | 5.1 | cyolo1 (ทำ) | 0.0–1.2 | ทำ: cyolo1 22.7 (U=0.154 F=0.002 S=0.949 S=0.372 L=0.333) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% |
| **B03** | ⚙️ cyolo | PostgreSQL schema, migration และ seed บัญชีทดสอบ | M · 1.5 | B01 | 9 | cyolo1 (ทำ) | 2.0–7.0 | ทำ: cyolo1 29.8 (U=0.154 F=0.006 S=0.91 S=0.657 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B04 | 🔍 review | กติกา R1-R4, G1-G12, การคิด conf_pct จาก logprobs, BUG_MODE=1 และ unit tests | M · 1.5 | B01 | 9 | yolo1 (ทำ), cyolo1 (ตรวจ) | 2.0–5.9 | ทำ: yolo1 49.0 (U=0.504 F=0.016 S=0.961 S=0.938 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% <br> ตรวจ: cyolo1 26.2 (U=0.154 F=0.002 S=0.898 S=0.657 L=0.333) · 0.45M ≈ 5ชม. 1.17% / สัปดาห์ 0.15% |
| B05 | ⚙️ cyolo | Mock AI แบบสตรีม (OpenAI-compatible) และ NGINX โหมดจำลอง | M · 1.5 | B01 | 6 | cyolo1 (ทำ) | 2.0–7.0 | ทำ: cyolo1 19.1 (U=0.154 F=0.006 S=0.859 S=0.438 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B09 | 🧠 yolo | แบ่งข้อมูล เทรน QLoRA (≤ 60 นาที) และวัด validation | L · 3 | B01 | 6 | yolo1 (ทำ) | 2.0–10.2 | ทำ: yolo1 40.1 (U=0.504 F=0.032 S=0.883 S=0.625 L=0.333) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| B10 | ⚙️ cyolo | GPU serving: vLLM 2 replica + LoRA, NGINX c1/c2/c3 และ cluster.sh | M · 1.5 | B01 | 4.5 | cyolo1 (ทำ) | 5.9–11.0 | ทำ: cyolo1 16.8 (U=0.154 F=0.006 S=0.82 S=0.328 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| **B07** | 🧠 yolo | Next.js API routes (auth, submit, results, SSE stream, override, report, telemetry, test API) | L · 3 | B03, B04 | 7.5 | yolo1 (ทำ) | 7.0–15.2 | ทำ: yolo1 41.3 (U=0.504 F=0.033 S=0.805 S=0.781 L=0.333) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| B06 | 🔍 review | Outbox Dispatcher แบบสตรีม (G4 4:1, G5 ลองซ้ำ, TTFT) และ SSE relay | L · 3 | B03, B04, B05 | 4.5 | yolo1 (ทำ), cyolo1 (ตรวจ) | 7.0–14.9 | ทำ: yolo1 32.1 (U=0.504 F=0.034 S=0.727 S=0.469 L=0.667) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% <br> ตรวจ: cyolo1 19.8 (U=0.154 F=0.003 S=0.797 S=0.328 L=0.333) · 0.90M ≈ 5ชม. 2.34% / สัปดาห์ 0.29% |
| B11 | 🧠 yolo | สคริปต์วัดชุดลับ, loadgen แบบสตรีม, failover และ Live Training Dashboard | M · 1.5 | B09, B10 | 3 | yolo1 (ทำ) | 11.0–15.1 | ทำ: yolo1 28.8 (U=0.504 F=0.018 S=0.688 S=0.312 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| **B08** | 🧠 yolo | หน้าเว็บทุกเส้นทาง พร้อม data-testid, หน้ารายละเอียดสตรีม และ build-stamp | L · 3 | B02, B07 | 4.5 | yolo1 (ทำ) | 15.2–23.4 | ทำ: yolo1 37.1 (U=0.504 F=0.036 S=0.61 S=0.469 L=0.0) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| **B12** | ⚙️ cyolo | รวมระบบ รัน Docker Compose โหมดจำลอง และ smoke test | M · 1.5 | B06, B08, B11 | 1.5 | cyolo1 (ทำ) | 23.4–28.4 | ทำ: cyolo1 19.3 (U=0.154 F=0.006 S=0.758 S=0.109 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |

## 4) Gantt แผน

![Gantt](gantt-plan.png)

## 5) รอบแจกงาน

| นาทีที่ | บล็อกที่เริ่ม |
|---|---|
| 0 | B01→cyolo1, B02→cyolo1 |
| 2 | B03→cyolo1, B04→yolo1+cyolo1, B09→yolo1, B05→cyolo1 |
| 5.9 | B10→cyolo1 |
| 7 | B07→yolo1, B06→yolo1+cyolo1 |
| 11 | B11→yolo1 |
| 15.2 | B08→yolo1 |
| 23.4 | B12→cyolo1 |

## 6) สรุป

- บล็อก 12 · แจกได้ 12 · agent พร้อมกันสูงสุด 5/6
- เวลาประมาณ 28.4 นาที (แท่ง Gantt) · ไฟล์ผลของทีม: `/workspace/plans/supporttriage/app/`

ต่อไป: `dagplan.py export supporttriage` → `dagplan.py run supporttriage` → `dagplan.py report supporttriage`
