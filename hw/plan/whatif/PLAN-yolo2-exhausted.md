# PLAN · supporttriage

**โจทย์:** สร้างระบบ SupportTriage (แทร็ก B ข้อ 5 · ป้ายเครื่อง hw-34b-cy2t4i · nonce cy2t4i7na6m0 · SEED 200011650) ครบ: เว็บ Next.js + PostgreSQL Outbox + Dispatcher แบบสตรีม + SSE ถึงเบราว์เซอร์ + โหมดจำลอง NGINX/mock-ai พอร์ต 3430 ตาม /workspace/cwn34b/hw/docs/DESIGN.md และชุด AI: แบ่งข้อมูล + เทรน Qwen3-4B-Instruct-2507 QLoRA ไม่เกิน 60 นาที, vLLM 1 replica ต่อ GPU (8001 / 8002) + NGINX c1/c2/c3, สคริปต์วัดชุดลับ/loadgen แบบสตรีม/failover และ Live Training Dashboard · โครงไฟล์ใน app/ = hw/app/ ของ repository ที่ส่ง

วางแผนเมื่อ 18/12/2026 10:01 · MAX_AGENTS 6 · บัญชี cyolo1, yolo1, yolo2 · ตัวปรับเวลา k (ยังไม่มี calib.json → k=1)

> แผนนี้ยังไม่ได้รันจริง — KC-QUEST เลือกบัญชีจากโควตา แล้วจำลองเวลาตาม dependency

## 1) โควตาของแต่ละบัญชี

| บัญชี | แพลน | ใช้ไป 5 ชม. | ใช้ไปสัปดาห์ | headroom | รีเซ็ต/หมดอายุ (ชม.) | U | slot | ที่มา |
|---|---|---|---|---|---|---|---|---|
| cyolo1 | default | 20% | 0% | **80%** | 168.0 | 0.125 | 3 | สมมติ (--accounts) |
| yolo1 | default | 20% | 0% | **80%** | 168.0 | 0.125 | 3 | สมมติ (--accounts) |
| yolo2 | default | 100% | 0% | **0%** | 168.0 | 0.125 | 0 | สมมติ (--accounts) |

- ⚠ ทุกบัญชีเป็นค่าสมมติ (--accounts มี % ครบ) → ไม่ได้เรียก team.py check/quota

## 2) DAG + สกิล + บัญชี

![DAG](dag.png)

**สายวิกฤต:** B01 → B03 → B07 → B08 → B12 · ยาว 9.6M tok

## 3) ตารางแจกงาน (เหตุผล KC-QUEST ทุกบล็อก)

| บล็อก | สกิล | ชื่อ | ขนาด · c | รอ | rank | บัญชี (บทบาท) | เริ่ม–จบ (นาที) | เหตุผล KC-QUEST |
|---|---|---|---|---|---|---|---|---|
| **B01** | ⚙️ cyolo | โครงโปรเจกต์ Docker Compose, .env.example และ Next.js scaffold | S · 0.6 | – | 9.6 | cyolo1 (ทำ) | 0.0–7.5 | ทำ: cyolo1 27.3 (U=0.125 F=0.002 S=0.784 S=0.7 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% |
| B02 | 🖼️ image | โลโก้ SupportTriage (PNG) | S · 0.6 | – | 5.1 | cyolo1 (ทำ) | 0.0–7.5 | ทำ: cyolo1 18.8 (U=0.125 F=0.002 S=0.769 S=0.372 L=0.333) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% |
| **B03** | ⚙️ cyolo | PostgreSQL schema, migration และ seed บัญชีทดสอบ | M · 1.5 | B01 | 9 | cyolo1 (ทำ) | 7.5–26.2 | ทำ: cyolo1 25.9 (U=0.125 F=0.005 S=0.73 S=0.657 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B04 | 🔍 review | กติกา R1-R4, G1-G12, การคิด conf_pct จาก logprobs, BUG_MODE=1 และ unit tests | M · 1.5 | B01 | 9 | yolo1 (ทำ), cyolo1 (ตรวจ) | 7.5–25.6 | ทำ: yolo1 30.6 (U=0.125 F=0.005 S=0.761 S=0.938 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% <br> ตรวจ: cyolo1 22.3 (U=0.125 F=0.001 S=0.718 S=0.657 L=0.333) · 0.45M ≈ 5ชม. 1.17% / สัปดาห์ 0.15% |
| B05 | ⚙️ cyolo | Mock AI แบบสตรีม (OpenAI-compatible) และ NGINX โหมดจำลอง | M · 1.5 | B01 | 6 | cyolo1 (ทำ) | 7.5–26.2 | ทำ: cyolo1 15.2 (U=0.125 F=0.005 S=0.679 S=0.438 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| B09 | 🧠 yolo | แบ่งข้อมูล เทรน QLoRA (≤ 60 นาที) และวัด validation | L · 3 | B01 | 6 | yolo1 (ทำ) | 7.5–32.5 | ทำ: yolo1 21.5 (U=0.125 F=0.01 S=0.683 S=0.625 L=0.333) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| B10 | ⚙️ cyolo | GPU serving: vLLM 2 replica + LoRA, NGINX c1/c2/c3 และ cluster.sh | M · 1.5 | B01 | 4.5 | cyolo1 (ทำ) | 25.6–44.4 | ทำ: cyolo1 13.0 (U=0.125 F=0.005 S=0.64 S=0.328 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| **B07** | 🧠 yolo | Next.js API routes (auth, submit, results, SSE stream, override, report, telemetry, test API) | L · 3 | B03, B04 | 7.5 | yolo1 (ทำ) | 26.2–51.2 | ทำ: yolo1 22.7 (U=0.125 F=0.01 S=0.605 S=0.781 L=0.333) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| B06 | 🔍 review | Outbox Dispatcher แบบสตรีม (G4 4:1, G5 ลองซ้ำ, TTFT) และ SSE relay | L · 3 | B03, B04, B05 | 4.5 | yolo1 (ทำ), cyolo1 (ตรวจ) | 26.2–62.5 | ทำ: yolo1 13.5 (U=0.125 F=0.01 S=0.527 S=0.469 L=0.667) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% <br> ตรวจ: cyolo1 15.9 (U=0.125 F=0.003 S=0.617 S=0.328 L=0.333) · 0.90M ≈ 5ชม. 2.34% / สัปดาห์ 0.29% |
| B11 | 🧠 yolo | สคริปต์วัดชุดลับ, loadgen แบบสตรีม, failover และ Live Training Dashboard | M · 1.5 | B09, B10 | 3 | yolo1 (ทำ) | 44.4–56.9 | ทำ: yolo1 10.4 (U=0.125 F=0.005 S=0.488 S=0.312 L=0.667) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |
| **B08** | 🧠 yolo | หน้าเว็บทุกเส้นทาง พร้อม data-testid, หน้ารายละเอียดสตรีม และ build-stamp | L · 3 | B02, B07 | 4.5 | yolo1 (ทำ) | 51.2–76.2 | ทำ: yolo1 11.7 (U=0.125 F=0.01 S=0.41 S=0.469 L=0.667) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% |
| **B12** | ⚙️ cyolo | รวมระบบ รัน Docker Compose โหมดจำลอง และ smoke test | M · 1.5 | B06, B08, B11 | 1.5 | cyolo1 (ทำ) | 76.2–95.0 | ทำ: cyolo1 15.4 (U=0.125 F=0.005 S=0.578 S=0.109 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% |

## 4) Gantt แผน

![Gantt](gantt-plan.png)

## 5) รอบแจกงาน

| นาทีที่ | บล็อกที่เริ่ม |
|---|---|
| 0 | B01→cyolo1, B02→cyolo1 |
| 7.5 | B03→cyolo1, B04→yolo1+cyolo1, B09→yolo1, B05→cyolo1 |
| 25.6 | B10→cyolo1 |
| 26.2 | B07→yolo1, B06→yolo1+cyolo1 |
| 44.4 | B11→yolo1 |
| 51.2 | B08→yolo1 |
| 76.2 | B12→cyolo1 |

## 6) สรุป

- บล็อก 12 · แจกได้ 12 · agent พร้อมกันสูงสุด 5/6
- เวลาประมาณ 95.0 นาที (แท่ง Gantt) · ไฟล์ผลของทีม: `/workspace/plans/supporttriage-wi/app/`

ต่อไป: `dagplan.py export supporttriage-wi` → `dagplan.py run supporttriage-wi` → `dagplan.py report supporttriage-wi`
