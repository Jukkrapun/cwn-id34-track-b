# DELIVERY · SupportTriage (แทร็ก B ข้อ 5) · `hw-34b-cy2t4i`

รายงานส่งมอบ (E3) · commit ที่ส่งตรวจ: เนื้อหา `457282b39e70bce9fe5e282d7ee4e3b76d94bf5f` (tag `hw-final` อยู่ที่ commit ถัดไปซึ่งเติมรหัสนี้ลงใน `submission.json` เท่านั้น) · Release: https://github.com/Jukkrapun/cwn-id34-track-b/releases/tag/hw-final (asset `adapter.tar.gz` sha256 `c5cb984ac606c3f3c26f3d90c583da17ee724724361299687fd68759471b129e` · 122,339,671 ไบต์ ตาม `results/train/model-card.json`)

## 1. สรุปผู้บริหาร

- **สิ่งที่ส่งมอบ:** เว็บ SupportTriage (Next.js + PostgreSQL Outbox + Dispatcher) ที่รับข้อความลูกค้าเป็นชุด จัด `category` · `intent` และสตรีมคำตอบร่าง (SSE) ด้วย `Qwen/Qwen3-4B-Instruct-2507` + QLoRA adapter ที่เทรนเอง แล้วให้สถานะ `OK` / `WARN` / `ALERT` / `INVALID` ตาม R1–R4 + G7 · มีหน้าแก้ป้าย รายงานรายวัน CSV และหน้า `/telemetry` · ฝั่งโมเดลเปิดด้วย vLLM 2 replica บนเครื่องเช่า 2 × RTX 4090 หลัง NGINX `least_conn` + Failover
- **เว็บ (โหมดจำลอง):** Playwright 61/61 ผ่าน (P1 54/54 · Test Case ขั้นต่ำข้อ 5 18/18) 2 รอบติดกันหลังแก้ FR-24 · Exit Criteria 7 ข้อผ่านครบ · ล่าบั๊ก `BUG_MODE=1` จับได้ 3 กติกา (R1 · R4 · G6) (`test/TEST-REPORT.md` · `test/BUG-HUNT.md`)
- **โมเดล:** QLoRA NF4 rank 16 · 2 epoch 1,000 step · เทรน 39.5 นาที (wall 39.9 นาที) ช่วง `train` ใน heartbeat 40.0 นาที ≤ 60 · validation 800 แถว: `macro_f1_category` **0.999** เทียบ Baseline **0.891** (+0.108) · `acc_intent` 99.9 เทียบ 81.3 · JSON ถูก 100% ทั้งคู่ · ชุดวัดผลลับ 200/200 ทั้ง 2 โมเดล error 0 (ค่าบนเฉลยลับผู้สอนเป็นผู้คำนวณ)
- **Serving (ผ่าน NGINX บนเครื่องที่เช่า):** ความจุที่ SLO (TTFT p95 ≤ 2,000 ms · speed p5 ≥ 15 token/s · error < 1%): c1 = **2** · c2 = **256** · c3 = **512** (ขอบล่าง · ขั้นสูงสุดของ ladder) ผู้ใช้พร้อมกัน · error 0 ทุกขั้น · Failover 256 ผู้ใช้ หยุด GPU 1 ที่วินาทีที่ 30.000 → error 0 / 120 / 0 (120 = สตรีมที่ค้างบน `8002`) → **ผ่าน**
- **ค่าเช่า:** **$1.825** ตาม `vast_billing.csv` (instance `66757218` · ลบเครื่องแล้ว · `results/cost.md`)
- **ข้อสรุป:** **ส่งมอบได้ตาม Exit Criteria** ของ Test Plan, SLO ของ Serving และเกณฑ์คุณภาพบน validation · มีข้อจำกัดที่ต้องแจ้งตามข้อ 5

## 2. ตาราง User Story → Requirement → Test Case → ผล (ทุกเรื่องที่เป็น Must · 21 เรื่อง)

Requirement จาก `docs/REQUIREMENTS.md` §4 · Test Case จาก `test/TEST-PLAN.md` §5 · ผลจาก `test/TEST-REPORT.md` (รอบ 3 · `BUG_MODE=0` · โหมดจำลอง) และไฟล์ผลบน GPU ใน `results/`

| User Story | Requirement | Test Case | ผล |
|---|---|---|---|
| US-01 วางข้อความเป็นชุด บรรทัดละข้อความ | FR-02 · FR-03 · FR-04 · FR-09 · BR-G1 · NFR-06 · NFR-12 | TC-G1-1 · TC-G1-2 · TC-SYS-1 · TC-UI-1 | ผ่าน 4/4 · ชุด 30 รายการได้สถานะครบภายใน 60 s · GPU: C1 ส่ง 10 ข้อความเป็น 1 ชุดผ่านเว็บ ได้สถานะ 10/10 `ERROR` 0 (`results/deploy/E2E.md`) |
| US-02 ปฏิเสธทั้งชุดเมื่อข้อความยาวเกินหรือมีบรรทัดว่าง | FR-03 · BR-G2 | TC-G2-1 · TC-G2-2 · TC-G2-3 · TC-G2-4 | ผ่าน 4/4 (500 รับ · 501 ปฏิเสธ · นับ code point) |
| US-03 ชุดด่วนสำหรับลูกค้าที่รอสาย | FR-02 · FR-03 · BR-G3 | TC-G3-1 · TC-G3-2 · TC-G3-3 · TC-G6-3 | ผ่าน 4/4 |
| US-04 งานด่วนแซงคิวได้ไม่เกิน 4 ติดกัน | FR-05 · BR-G4 | TC-G4-1 · TC-G4-2 · TC-G4-3 · TC-G4-4 | ผ่าน 4/4 |
| US-05 บอกหมวด เจตนา และร่างคำตอบ | FR-06 · FR-07 · FR-10 · NFR-04 | TC-R1-2 · TC-SSE-1 · TC-G5-3 · TC-SYS-1 | ผ่าน 4/4 · GPU: `json_valid` 100% (validation 1,600 · ชุดลับ 400 คำขอ) · `answer` ครบทุกบรรทัด |
| US-06 คำตอบร่างขึ้นทีละคำ (สตรีม) | FR-10 · NFR-01 | TC-SSE-1 | ผ่าน 1/1 · GPU: E2E ผ่านเว็บ TTFT 255–855 ms (10 รายการ) · c3 TTFT p95 ≤ 727 ms ถึง 512 ผู้ใช้ |
| US-07 เรื่องเงินที่มั่นใจขึ้นจัดการทันที (R1) | FR-08 · BR-R1 · BR-G7 | TC-R1-1 … TC-R1-6 · TC-PRI-1 | ผ่าน 7/7 · GPU: E2E รายการ `PAYMENT` · `REFUND` ได้ `ALERT` |
| US-08 หมวดอื่นที่ไม่มั่นใจให้คนดู (R2) | FR-08 · BR-R2 | TC-R2-1 · TC-R2-2 · TC-R2-3 · TC-PRI-3 | ผ่าน 4/4 |
| US-09 คำตอบร่างสั้นเกินให้ขึ้นต้องดู (R3) | FR-08 · BR-R3 · BR-G7 | TC-R3-1 · TC-R3-2 · TC-R3-3 · TC-PRI-1 · TC-PRI-3 | ผ่าน 5/5 |
| US-10 ข้อความใช้ไม่ได้เป็น `INVALID` (R4) | FR-08 · BR-R4 · BR-G7 | TC-R4-1 … TC-R4-5 · TC-PRI-2 | ผ่าน 6/6 |
| US-11 ป้ายที่หนักที่สุดชนะ (G7) | FR-08 · BR-G7 | TC-PRI-1 · TC-PRI-2 · TC-PRI-3 · TC-R4-5 | ผ่าน 4/4 |
| US-12 แก้ป้ายพร้อมเหตุผล และเก็บประวัติ | FR-11 · BR-G8 · BR-G12 | TC-G8-1 · TC-G8-2 · TC-G8-3 · TC-G8-4 | ผ่าน 4/4 (เหตุผล 9 ปฏิเสธ · 10 · 11 รับ) |
| US-14 รายงานรายวันแยกทีม ตามเวลาไทย | FR-12 · BR-G9 · NFR-13 | TC-G9-1 · TC-G9-2 · TC-G9-3 · TC-G11-1 | ผ่าน 4/4 |
| US-15 รายงานขึ้นสีแดงเมื่ออัตราปกติ < 60% | FR-12 · BR-G10 | TC-G9-1 · TC-G10-1 · TC-G10-2 | ผ่าน 3/3 (59.9 แดง · 60.0 ไม่แดง · 59.95 → 60.0 ไม่แดง) |
| US-17 แบ่งสิทธิ์ 3 บทบาท เห็นเฉพาะทีมตัวเอง | FR-01 · FR-09 · FR-21 · BR-G12 | TC-LOGIN-1 · TC-G12-1 · TC-G12-2 · TC-G12-3 | ผ่าน 4/4 |
| US-18 หน้าสถานะระบบ: คิวค้างและเครื่องที่ทำงาน | FR-14 · BR-G12 | TC-SYS-1 · TC-SYS-2 · TC-G12-2 | ผ่าน 3/3 · GPU: `/telemetry` เห็น `8001` / `8002` ทั้ง 2 กลุ่ม (`gpu-e2e.gif` · `gpu-load.gif` · `gpu-failover.gif`) |
| US-19 ลองส่งซ้ำไม่เกิน 3 ครั้ง แล้วส่งใหม่เองได้ | FR-06 · FR-16 · BR-G5 · NFR-03 | TC-G5-1 · TC-G5-2 · TC-G5-3 | ผ่าน 3/3 |
| US-20 ปฏิเสธชุดปกติเมื่อคิวเต็ม พร้อมบอกเวลารอ | FR-03 · BR-G6 | TC-G6-1 · TC-G6-2 · TC-G6-3 · TC-G6-4 | ผ่าน 4/4 (P + n = 200 รับ · 201 → 429 `Retry-After`) |
| US-22 โมเดลแม่นทุกหมวด | FR-07 · NFR-04 · NFR-05 · NFR-11 | วัดในระยะ M/C (ไม่อยู่ใน Test Plan) | **ผ่านบน validation / ชุดลับรอผล** · NFR-04: validation 0.999 ≥ 0.850 · NFR-05: +0.108 ≥ 0.050 · F1 ต่ำสุดรายหมวด 0.9919 (`SHIPPING`) · NFR-11: ช่วง `train` 40.0 นาที ≤ 60 · seed 200011650 · 8,000 / 800 แถว |
| US-23 ข้อความลูกค้าไม่ออกนอกเครื่องที่เช่า และมี key | FR-06 · FR-20 · NFR-08 · NFR-09 | TC-SYS-3 · TC-SYS-4 | ผ่าน 2/2 · GPU: upstream ใน `nginx_access.log` 64,248 บรรทัดมีเฉพาะ `127.0.0.1:8001` / `8002` · ทุกบรรทัด HTTP 200 · key ตรวจที่ NGINX จากไฟล์ที่ไม่ commit |
| US-24 GPU ใบหนึ่งดับ อีกใบรับงานต่อ | FR-14 · NFR-10 | TC-SYS-2 | ผ่าน 1/1 · GPU: Failover error [40, 90) = 0 (2,890 คำขอ) · `nginx_error.log` 140 บรรทัดของ `8002` ภายใน 1 วินาที · heartbeat GPU 1 21,896 → 1 MiB ภายใน 3.25 วินาที |

Should / Could (ไม่บังคับในตารางนี้): US-13 · US-16 · US-21 · US-25 มี Test Case และผ่านทั้งหมดใน `TEST-REPORT.md` (US-21 TTFT ≤ 2 s ผ่านใน `summary.json` ทุกขั้นที่นับเป็นความจุ)

## 3. ผล Serving (สรุปจาก `results/serving/SERVING.md`)

| แบบ | ตั้งค่า | ความจุ | ที่ความจุ: TTFT p95 / speed p5 | `tokens_per_s` ที่ความจุ |
|---|---|---:|---:|---:|
| c1 | 1 replica GPU 0 · `--max-num-seqs 1` | 2 | 1,202 ms / 82.816 token/s | 79.25 |
| c2 | 1 replica GPU 0 · `--max-num-seqs 256` | 256 | 757 ms / 23.476 token/s | 5,741.667 |
| c3 | 2 replica (1 ต่อ GPU) · `--max-num-seqs 256` · NGINX `least_conn` `max_fails=1 fail_timeout=30s` | 512 (ขอบล่าง) | 727 ms / 22.861 token/s | 11,552.767 |

- ทุก replica: `--gpu-memory-utilization 0.90` · `--max-model-len 4096` · `--enable-lora --max-lora-rank 64` · อัตราส่วนความจุ c2 ÷ c1 = 128.0 · c3 ÷ c2 = 2.0 · error rate 0.0% ทุกขั้นทุกแบบ · ค่าใน `summary.json` ตรงกับที่คำนวณซ้ำจาก `loadgen_raw.jsonl` ทุกขั้น
- คอขวด: c1 = คิวทีละคำขอ (throughput คงที่ ≈ 1 rps) · c2 = เพดาน 256 สตรีม + กำลังของ GPU เดียว (N = 512: TTFT p95 4,653 ms) · c3 = กำลังคำนวณของ GPU ทั้ง 2 ใบ (util 97.5% / 98% · กำลังไฟ 420.81 / 444.57 W ที่ N = 512)
- Failover: N_f = 256 · หยุด `8002` ที่ 10:41:59.192Z (วินาทีที่ 30.000) · error 0 / 120 / 0 · ผ่าน · NGINX ลองซ้ำไป `8001` ให้ 8 คำขอที่ยังไม่ได้ header
- C1 (E2E ผ่านเว็บโหมด GPU): 10/10 ข้อความได้สถานะ · `ERROR` 0 · `8001` 5 · `8002` 5 · `request_id` ทั้ง 10 ค่าใน `E2E.md` พบใน `nginx_access.log` ค่าละ 1 บรรทัด และ upstream ตรงกับ `x_upstream` ทุกค่า

## 4. คุณภาพโมเดล (สรุปจาก `results/train/COMPARE.md`)

| ตัวชี้วัด (validation 800 แถว) | Baseline | Trained |
|---|---:|---:|
| `macro_f1_category` | 0.891 | **0.999** |
| `acc_intent` | 81.3 | **99.9** |
| `json_valid_pct` | 100.0 | 100.0 |

- ชุดวัดผลลับ: `baseline_predictions.jsonl` และ `predictions.jsonl` ครบ 200/200 · error 0 · `8001` / `8002` = 100 / 100 (Baseline) · 99 / 101 (Trained) · ทุก `request_id` พบใน `nginx_access.log` 1 ครั้ง · สองโมเดลตอบ `category` ตรงกัน 176/200
- ข้อผิดพลาดหลักของ Baseline: นิยามหมวดของ Dataset (`CANCEL` → `REFUND` · `DELIVERY` → `ORDER` / `SHIPPING` · `FEEDBACK` → `REFUND` / `CONTACT`) · Trained ผิด 1 `category` (`DELIVERY` → `SHIPPING`) และ 1 `intent` บน validation · ไม่พบ Overfitting ใน 2 epoch (`val_loss` 0.479445 → 0.454923)

## 5. สิ่งที่ยังไม่ผ่านหรือต้องแจ้ง

| # | เรื่อง | รายละเอียด | ผลกระทบ |
|---|---|---|---|
| 1 | งานปิดท้าย (E1) · **ทำแล้ว** | `vast_billing.csv` export 2026-12-19T15:10:32Z (4.3 ชม. หลังลบเครื่อง) · push `instances_empty.txt` (10:53:24Z) · `vast_backcheck.mp4` (31.4 วินาที) · `vast_billing.csv` ขึ้น `evidence-live` แล้ว (commit `77df8ed`) · `results/cost.md` ยอด $1.825 = ผลรวม 4 แถวของ instance `66757218` · fine-grained token ลบหลัง push ปิดงาน · tag/Release `hw-final` สร้างพร้อมการส่ง | — |
| 2 | ปัญหาตอนติดตั้งบนเครื่อง (`setup`) | (1) ดาวน์โหลดจาก Hugging Face ล้มเพราะ Brotli 1.1 → อัปเกรดเป็น 1.2.1 (2) Triton ต้องการ C compiler → `apt install gcc` · ชุดที่ใช้จริง: vLLM 0.35.0 · torch 2.14.0+cu130 · transformers 5.25.1 · peft 0.22.0 · bitsandbytes 0.51.0 · ช่วง `setup` 22.9 นาที | ไม่มีผลกับผล · ควรเพิ่ม 2 ขั้นนี้ใน `RUNBOOK-GPU.md` |
| 3 | M4b · ระบุ `id` ที่ตอบผิดบนชุดลับไม่ได้ | อ่านคำตอบของ Trained ครบ 200 รายการแล้วไม่พบรายการที่มั่นใจว่าผิด · `COMPARE.md` §2 ระบุ 5 รายการที่เสี่ยงที่สุดแต่ไม่ยืนยันว่าผิด | M4b อาจได้ 0 (ต้องการ ≥ 3 `id` ที่ผิดจริง ≥ 80%) |
| 4 | ความจุ c3 เป็นขอบล่าง | c3 ผ่านที่ N = 512 ซึ่งเป็นขั้นสุดท้ายของ ladder ของโจทย์ · ความจุจริงไม่ทราบ (คาดว่า < 1,024 จากผล c2 ที่ 512 ต่อ GPU) | ไม่เสียคะแนน · อัตราส่วน c3 ÷ c2 = 2.0 เป็นค่าขั้นต่ำ |
| 5 | Failover มี error 120 ในช่วง [30, 40) | สตรีมที่ส่งอยู่บน `8002` ตอน SIGKILL ขาดก่อน `[DONE]` (`stream_broken`) · NGINX ลองซ้ำสตรีมที่ส่ง byte แล้วไม่ได้ | ไม่กระทบเกณฑ์ผ่าน (ใช้ช่วง [40, 90) = 0) |
| 6 | `gpu-failover.gif` · `8001` แสดง `down` ชั่วครู่ | ไม่กี่วินาทีก่อนหยุด `8002` หน้า `/telemetry` แสดง `8001` เป็น `down` 1 ภาพ เพราะกติกา "ไม่มีคำตอบจาก upstream นั้นเกิน 30 วินาที" (ภาระมาจาก `loadgen` ไม่ใช่เว็บ) แล้วกลับเป็น `up` · หลังหยุด `8002` เป็น `down` จนจบคลิป | ผู้ตรวจอาจสงสัยฉาก failover · หลักฐานหลักคือ `failover_timeline.json` · `nginx_error.log` · heartbeat (ไม่มีบรรทัดของ `8001` ใน `nginx_error.log`) |
| 7 | heartbeat บางบรรทัด GPU < 500 MB (K4) | ช่วง `eval` 10 บรรทัดแรก (09:51:26–09:52:12 ก่อน vLLM โหลดเสร็จ) · ช่วง `load` 16 บรรทัดระหว่างสลับแบบ c1 → c2 → c3 (vLLM ปิดแล้วเปิดใหม่) · ช่วง c1/c2 GPU 1 มีเพียง replica สำรอง `8099` (10,560 / 10,704 MiB · util 0%) ที่ไม่อยู่ใน upstream · ทั้ง 2 ใบมีบรรทัดที่ ≥ 500 MB และ util > 0% ทั้งช่วง `eval` และ `load` | ถ้า K4 ตีความว่าทุกบรรทัดต้อง ≥ 500 MB อาจถูกเตือน · ตามข้อความของ K4 ("อย่างน้อย 1 บรรทัดต่อใบ") ควรผ่าน |
| 8 | validation มองโลกในแง่ดี | validation มีข้อความซ้ำกับชุดเทรน 57 ข้อความ (`DATA-CARD.md`) และ Dataset แต่งจากแม่แบบ · 0.999 จึงอาจสูงกว่าข้อความลูกค้าจริง | ควรวัดซ้ำกับข้อความจริงก่อนใช้งานจริง |
| 9 | การปัด `acc_intent` ของ Baseline | 650/800 = 81.25 พอดี · `val_metrics.json` ปัดครึ่งขึ้นได้ 81.3 · `round()` ของ Python ได้ 81.2 | ไม่ใช่ตัวชี้วัดหลัก ไม่กระทบ M4a |
| 10 | `model-card.json` ช่อง `serve` | เขียน `--max-lora-rank 16` (คำสั่งตัวอย่าง) แต่ที่รันจริงคือ 64 ตาม `cluster.sh` และ `vllm_*.log` · ไม่แก้ไฟล์เพราะต้องคงไฟล์ผลจากเครื่องที่เช่าไว้ตามเดิม | ไม่มีผลกับคำตอบ (adapter rank 16 ≤ 64) |
| 11 | ตัวเลขสรุปใน `docs/USER-STORIES.md` | บรรทัดสรุปเขียน "Must 20 · Should 4 · Could 1" แต่ตารางมี Must 21 (US-15 เป็น Must) · Should 3 (US-13 · US-16 · US-21) · Could 1 | ตารางในข้อ 2 ใช้ 21 เรื่องตามตาราง · ควรแก้บรรทัดสรุปก่อนส่ง |

ไฟล์ใน `results/train` · `results/quality` · `results/serving` ที่มาจากเครื่องที่เช่าไม่ถูกแก้หลังคัดลอก (เพิ่มเฉพาะ `COMPARE.md` และ `SERVING.md`) · `loadgen_raw.jsonl` (28.6 MB) และ `nginx_access.log` (7.6 MB) เล็กกว่า 50 MB จึงไม่บีบอัด

## 6. ข้อสรุปตาม Exit Criteria

| เกณฑ์ | ค่าเป้าหมาย | ผล | สถานะ |
|---|---|---|---|
| EX-1 P1 ผ่าน · ขั้นต่ำข้อ 5 | 100% (54/54) · 18/18 | 54/54 · 18/18 (ทั้ง 3 รอบ) | ผ่าน |
| EX-2 ทั้งหมดผ่าน · จัดประเภทข้อไม่ผ่าน | ≥ 95% (≥ 58/61) | 61/61 (รอบ 3) · รอบ 1 60/61 (TC-UI-1 เว็บผิด ปิดแล้ว) | ผ่าน |
| EX-3 ข้อบกพร่องระดับสูงที่เปิด | 0 | 0 | ผ่าน |
| EX-4 P1 ผ่าน 3 รอบติด (flaky) | 0 | 162/162 · retries 0 | ผ่าน |
| EX-5 GIF | 61/61 · ≤ 3 MB · ≤ 20 s · รวม ≤ 80 MB | 61/61 · ใหญ่สุด 1.42 MB · ยาวสุด 19.5 s · รวม 36.38 MB | ผ่าน |
| EX-6 Traceability | FR 24/24 · BR 16/16 | 24/24 · 16/16 | ผ่าน |
| EX-7 D5 จับบั๊ก | ≥ 3 กติกา | 3 (R1 · R4 · G6) | ผ่าน |
| NFR-01 / 02 / 03 SLO (`summary.json`) | TTFT p95 ≤ 2,000 ms · speed p5 ≥ 15.0 · error < 1% | c3 ผ่านถึง 512 ผู้ใช้ (727 ms · 22.861 · 0%) | ผ่าน |
| NFR-10 Failover | error [40, 90) = 0 | 0 | ผ่าน |
| NFR-04 / NFR-05 คุณภาพ | ≥ 0.850 · ดีกว่า Baseline ≥ 0.050 | validation 0.999 · +0.108 (ชุดลับรอผล) | ผ่านบน validation |
| NFR-11 เวลาเทรน | ช่วง `train` ≤ 60 นาที | 40.0 นาที | ผ่าน |

**ส่งมอบได้** — Exit Criteria ของ Test Plan (EX-1 ถึง EX-7) ผ่านครบตาม `TEST-REPORT.md` · Serving ผ่าน SLO และ Failover ตาม `summary.json` · คุณภาพบน validation ผ่านทั้งค่าเป้าหมายและส่วนต่างกับ Baseline · ความจุที่รับรองคือ **512 ผู้ใช้พร้อมกัน** บน 2 × RTX 4090 (ขั้นสูงสุดที่วัด) และ 256 ผู้ใช้เมื่อเหลือ GPU เดียว · **เงื่อนไขที่ลูกค้าต้องรับทราบ:** ค่าบน validation อาจสูงกว่าข้อความลูกค้าจริง (ข้อ 5 #8) จึงควรให้หัวหน้ากะตรวจทานรายการ `ALERT` ของหมวดเรื่องเงินช่วงแรกของการใช้งาน
