# SERVING · SupportTriage (C5 · `hw-34b-cy2t4i`)

- **เครื่อง:** Vast.ai instance `66757218` · 2 × RTX 4090 (24,564 MiB ต่อใบ) · 32 vCPU (`cpu_cores_effective`) · Washington, US · ช่วง `load` 10:05:16–10:41:26 UTC · `failover` 10:41:26–10:43:59 UTC (2026-12-19 · เวลาจาก heartbeat)
- **โมเดล:** `Qwen/Qwen3-4B-Instruct-2507` + LoRA `trained` (QLoRA rank 16 · `adapter.tar.gz`) · vLLM 0.35.0 · ทุกคำขอของ `loadgen` ใช้ `model = trained` · `stream: true` · `temperature: 0` · `max_tokens: 256` · `stream_options: {"include_usage": true}` · prompt ชุดเดียวกับ `results/train/prompt.md`
- **SLO (โจทย์หัวข้อ 8):** p95 `ttft_ms` ≤ **2,000 ms** และ p5 `speed_tps` ≥ **15.0 token/s** และ error rate < **1%** · protocol ตายตัว: warm-up 10 s + วัด 60 s ต่อขั้น · closed-loop think time 0 · N = 1, 2, 4, …, 512 · `loadgen` รันบนเครื่องที่เช่ายิง `http://127.0.0.1:8080`
- ทุกค่าในเอกสารนี้มาจาก `summary.json` · `failover_timeline.json` · `nginx_access.log` · `nginx_error.log` และ heartbeat (`evidence-live`) · ตรวจซ้ำจาก `loadgen_raw.jsonl` ด้วยนิยามของ `hw_checker` (นับ `t_start` ใน [เริ่มขั้น + 10 s, เริ่มขั้น + 70 s) · nearest-rank) แล้วได้ `requests` · `ttft_p95_ms` · `speed_p5_tps` · `throughput_rps` · `tokens_per_s` · error · `pass` · `capacity` ตรงกับ `summary.json` ทุกขั้นของ c1 · c2 · c3 (ทุกขั้นมีเฉพาะ `run = 1`)

## 1. ค่าที่ตั้งจริง

| ค่า | `c1` | `c2` | `c3` |
|---|---|---|---|
| upstream ใน NGINX | `127.0.0.1:8001` | `127.0.0.1:8001` | `127.0.0.1:8001` (GPU 0) · `127.0.0.1:8002` (GPU 1) |
| จำนวน process (vLLM replica) ที่รับงาน | 1 (GPU 0) | 1 (GPU 0) | 2 (1 ต่อ GPU) |
| `--max-num-seqs` | **1** | **256** (Continuous Batching) | **256** ต่อ replica |
| `--gpu-memory-utilization` | 0.90 | 0.90 | 0.90 ทั้ง 2 replica |
| `--max-model-len` | 4096 | 4096 | 4096 |
| LoRA | `--enable-lora --lora-modules trained=<adapter> --max-lora-rank 64` (adapter จริง rank 16) | เหมือน c1 | เหมือน c1 |
| `MAX_BATCH` | ไม่ใช้ (แทร็ก B) | ไม่ใช้ | ไม่ใช้ |
| replica สำรองบน GPU 1 | `8099` (ไม่อยู่ใน upstream · ดูข้อ 5) | `8099` (ไม่อยู่ใน upstream) | ไม่มี |
| NGINX | `least_conn` · `max_fails=1 fail_timeout=30s` · `keepalive 64` · `proxy_next_upstream error timeout non_idempotent` · `proxy_next_upstream_tries 2` · `proxy_connect_timeout 2s` · `proxy_read_timeout 90s` · `proxy_buffering off` · `worker_processes 2` · `worker_connections 8192` | เหมือน c1 | เหมือน c1 |
| ไฟล์ | `nginx_c1.conf` | `nginx_c2.conf` | `nginx.conf` |

- ค่า vLLM มาจาก `hw/app/ai/serve/cluster.sh` (`start c1|c2|c3`) และตรงกับบรรทัด `non-default args` ใน `vllm_8001.log` / `vllm_8002.log` บนเครื่องที่เช่า (`max_num_seqs` 1 · 256 · `gpu_memory_utilization` 0.9 · `max_model_len` 4096 · `enable_lora` True · `max_lora_rank` 64) · ไฟล์ `vllm_*.log` ไม่ได้ commit
- `nginx_c1.conf` กับ `nginx_c2.conf` ต่างกันเฉพาะบรรทัดคอมเมนต์แรก (upstream ตัวเดียว `8001`) · c1 ต่างจาก c2 ที่ replica เปิดด้วย `--max-num-seqs 1` · `nginx.conf` (c3) เพิ่ม `server 127.0.0.1:8002 max_fails=1 fail_timeout=30s`
- KV cache ของ replica ที่ `--max-num-seqs 256` = 81,408 token ต่อ GPU (`vllm_8001.log` · `vllm_8002.log`)
- API key ตรวจที่ NGINX ผ่าน `map $http_authorization` + `include /etc/nginx/hw_auth.map` (ไฟล์นี้อยู่บนเครื่องที่เช่า ไม่อยู่ใน repository) · key ไม่ถูกส่งต่อไป vLLM (`proxy_set_header Authorization ""`)
- `model-card.json` ช่อง `serve` เขียน `--max-lora-rank 16` ซึ่งเป็นคำสั่งตัวอย่าง · ค่าที่รันจริงคือ 64 ตามตารางนี้ (ไม่มีผลกับคำตอบ เพราะ adapter rank 16 ≤ 64)

## 2. ความจุ 3 แบบ

| แบบ | ความจุ (N สูงสุดที่ผ่าน SLO) | ที่ความจุ: TTFT p95 / speed p5 / rps / token/s | หยุดที่ |
|---|---:|---|---|
| **`c1`** 1 replica · `--max-num-seqs 1` | **2** | 1,202 ms / 82.816 / 1.0 / 79.25 | N = 4 (3,204 ms) และ N = 8 (7,311 ms) ไม่ผ่าน 2 ขั้นติดกัน |
| **`c2`** 1 replica · Continuous Batching 256 | **256** | 757 ms / 23.476 / 71.4667 / 5,741.667 | N = 512 (4,653 ms) ไม่ผ่าน และเป็นขั้นสุดท้ายของ ladder |
| **`c3`** 2 replica · 2 GPU · NGINX `least_conn` | **512** (ขอบล่าง) | 727 ms / 22.861 / 143.8 / 11,552.767 | ผ่านครบทุกขั้นจนถึง N = 512 ซึ่งเป็นขั้นสูงสุดของ ladder |

**อัตราส่วนความจุ**

- **c2 ÷ c1 = 256 ÷ 2 = 128.0**
- **c3 ÷ c2 = 512 ÷ 256 = 2.0** (ขอบล่าง: c3 ผ่านที่ N = 512 ซึ่งเป็นขั้นสูงสุดที่โจทย์กำหนด จึงไม่รู้ความจุจริงที่สูงกว่านี้)
- (เพิ่มเติม) c3 ÷ c1 = 256.0 · `tokens_per_s` ที่ความจุ: c2 ÷ c1 = 5,741.667 ÷ 79.25 = 72.45 · c3 ÷ c2 = 11,552.767 ÷ 5,741.667 = 2.01

**ผลทุกขั้น (`summary.json` · TTFT p95 ms / speed p5 token/s / throughput rps / ผ่าน SLO)** · error rate = 0.0% ทุกขั้นของทุกแบบ

| N | `c1` | `c2` | `c3` |
|---:|---|---|---|
| 1 | 67 / 82.789 / 0.95 / ✓ | 30 / 82.700 / 1.0167 / ✓ | 27 / 82.653 / 1.0167 / ✓ |
| 2 | **1,202 / 82.816 / 1.0 / ✓** | 40 / 83.563 / 2.0333 / ✓ | 41 / 82.529 / 2.0333 / ✓ |
| 4 | 3,204 / 82.840 / 1.0167 / ✗ | 47 / 83.608 / 4.0667 / ✓ | 46 / 83.004 / 4.0667 / ✓ |
| 8 | 7,311 / 82.867 / 1.0 / ✗ (หยุด) | 48 / 82.340 / 8.0 / ✓ | 46 / 83.781 / 8.15 / ✓ |
| 16 | — | 56 / 78.292 / 15.3167 / ✓ | 47 / 82.579 / 15.9833 / ✓ |
| 32 | — | 73 / 69.063 / 26.9667 / ✓ | 51 / 78.324 / 30.5833 / ✓ |
| 64 | — | 112 / 56.034 / 43.6167 / ✓ | 68 / 68.744 / 53.7333 / ✓ |
| 128 | — | 179 / 36.302 / 58.5 / ✓ | 105 / 55.930 / 87.5667 / ✓ |
| 256 | — | **757 / 23.476 / 71.4667 / ✓** | 176 / 36.510 / 116.35 / ✓ |
| 512 | — | 4,653 / 18.396 / 60.2833 / ✗ | **727 / 22.861 / 143.8 / ✓** |

`tokens_per_s` (`summary.json`): c1 76.3 · 79.25 · 78.967 · 78.033 · c2 81.117 → 5,741.667 (N = 256) → 4,843.05 (N = 512) · c3 81.133 → 11,552.767 (N = 512)

การกระจายงานใน c3 (คำขอที่นับ): ทุกขั้นแต่ละกลุ่ม GPU ได้ 47.5–52.5% เช่น N = 512 → `8001` 4,282 · `8002` 4,346 คำขอ (49.6% / 50.4%) · N = 256 → 3,466 / 3,515

## 3. คอขวด

1. **c1 — รับทีละคำขอ (`--max-num-seqs 1`):** throughput คงที่ราว 1 คำขอต่อวินาทีทุกขั้น (0.95 · 1.0 · 1.0167 · 1.0 rps) และ `tokens_per_s` 76.3–79.25 ซึ่งเท่ากับความเร็วของสตรีมเดียว (speed p5 82.789–82.867 token/s) · เมื่อ N เพิ่ม คำขอต้องรอคิวใน vLLM ทั้งหมด TTFT p95 จึงโตตาม N (67 → 1,202 → 3,204 → 7,311 ms ≈ (N − 1) × เวลาบริการราว 1 s) · heartbeat ช่วง c1 GPU 0 util มัธยฐาน 100% แต่กำลังไฟสูงสุดเพียง **252.47 W** (ช่วง c2 N = 256 ขึ้นถึง 421.96 W) → GPU ถูกใช้ทีละสตรีมแบบ memory-bound · คอขวดคือการจัดคิวทีละคำขอ ไม่ใช่กำลังคำนวณ
2. **c2 — Continuous Batching ทำให้ความจุขึ้น 128 เท่า แต่ชนเพดาน 256 สตรีมและกำลังของ GPU เดียว:** `tokens_per_s` เพิ่มจาก 81.117 (N = 1) เป็น 5,741.667 (N = 256) ขณะที่ speed p5 ต่อสตรีมลดจาก 82.700 เหลือ 23.476 token/s (ใกล้เกณฑ์ 15.0) · heartbeat ช่วง N = 256 GPU 0 util มัธยฐาน 98% กำลังไฟสูงสุด 421.96 W · ที่ N = 512 เกิน `--max-num-seqs 256`: `vllm_8001.log` ช่วง 10:24:45–10:25:45 UTC แสดง `Running` 247–254 · `Waiting` 243–254 คำขอ ขณะที่ KV cache ใช้เพียง 22.2–36.7% → ครึ่งหนึ่งของคำขอรอคิว TTFT p95 กระโดดจาก 757 เป็น **4,653 ms** และ `tokens_per_s` ลดเหลือ 4,843.05 · คอขวดของ c2 คือ **เพดาน `max-num-seqs` ร่วมกับกำลังคำนวณของ GPU เดียว** (ไม่ใช่หน่วยความจำ KV cache) · การเพิ่ม `max-num-seqs` ไม่ช่วยมาก เพราะ speed p5 ที่ N = 512 (18.396) ก็ใกล้เกณฑ์ 15.0 แล้ว
3. **c3 — 2 GPU แบ่งงานเท่ากัน ได้เกือบ 2 เท่าพอดี:** ที่ N = 512 แต่ละ replica รับราว 256 สตรีม ผลจึงใกล้กับ c2 ที่ N = 256 แทบทุกค่า (TTFT p95 727 เทียบ 757 ms · speed p5 22.861 เทียบ 23.476 token/s) และ `tokens_per_s` 11,552.767 = 2.01 เท่าของ c2 · heartbeat ช่วง N = 512 util มัธยฐาน GPU 0 **97.5%** · GPU 1 **98%** กำลังไฟสูงสุด **420.81 W** / **444.57 W** (ค่าสูงสุดของ GPU 1 ตลอดการเช่า) → คอขวดของ c3 คือ **กำลังคำนวณของ GPU ทั้ง 2 ใบ** · NGINX ไม่เป็นคอขวด (error 0 · ไม่มีบรรทัดใน `nginx_error.log` ช่วง c1–c3 · ทุกบรรทัดของ `nginx_error.log` อยู่ในช่วง failover) · ขั้นถัดไป (N = 1,024) อยู่นอก ladder ของโจทย์ แต่จากผล c2 ที่ N = 512 ต่อ GPU (4,653 ms) คาดว่า c3 จะไม่ผ่านที่ N = 1,024

## 4. Failover (C4)

| เรื่อง | ค่า |
|---|---|
| ผู้ใช้ | N_f = max(1, ⌊512 × 0.5⌋) = **256** · โมเดล `trained` |
| `t0_utc` | 2026-12-19T10:41:29.192Z |
| `stop_utc` | 2026-12-19T10:41:59.192Z (**วินาทีที่ 30.000**) · `cluster.sh kill-gpu1` (SIGKILL vLLM + EngineCore ของ `8002`) · rc 0 · คำสั่งจบ 10:41:59.881Z |
| `restart_utc` | `null` (ไม่เปิด `8002` กลับจนครบ 90 วินาทีและจบช่วง `failover`) |
| `stopped_upstreams` | `127.0.0.1:8002` |

| ช่วง (วินาที) | คำขอ | error | `stream_broken` | throughput เฉลี่ย |
|---|---:|---:|---:|---:|
| [0, 30) | 3,442 | **0** | 0 | 114.7 rps |
| [30, 40) | 950 | **120** | 120 | — |
| [40, 90) | 2,890 | **0** | 0 | 57.8 rps (เหลือ GPU 0) |

- **ผ่าน** (`errors_40_90 = 0`) · error ทั้ง 120 รายการของช่วง [30, 40) เป็นสตรีมที่กำลังส่งอยู่บน `8002` ตอนหยุด (`status` 200 · `stream_broken` · `x_upstream = 127.0.0.1:8002`) ซึ่ง NGINX ลองซ้ำไม่ได้เพราะส่ง byte แรกให้ผู้เรียกไปแล้ว · ตามโจทย์ คำขอที่เริ่มก่อนวินาทีที่ 30 แต่ยังไม่จบตอนหยุดนับเป็นช่วง [30, 40)
- คำขอที่ยังไม่ได้ header ตอนหยุด 8 รายการถูก NGINX ลองซ้ำไป `8001` สำเร็จ (`x_upstream = "127.0.0.1:8002, 127.0.0.1:8001"`) · ช่วง [40, 90) ทุกคำขอจบที่ `8001`: 2,889 ตรงไป GPU 0 · 1 คำขอ (10:42:30Z) ลอง `8002` ก่อนเมื่อครบ `fail_timeout=30s` แล้วย้ายไป `8001` · error 0
- `nginx_error.log`: **140** บรรทัดที่อ้าง upstream `127.0.0.1:8002` เวลา `10:41:59` (ภายใน 1 วินาทีหลังหยุด) · 124 บรรทัด `upstream prematurely closed connection while reading upstream` · 8 บรรทัด `... while reading response header from upstream` · 8 บรรทัด `[warn] upstream server temporarily disabled` · ตามด้วย `connect() failed (111)` + `temporarily disabled` ที่ 10:42:30 และ 10:43:01 (NGINX ลองใหม่ทุก 30 วินาทีตาม `fail_timeout`) · ทั้งไฟล์มี 144 บรรทัดและทุกบรรทัดเป็นของ `8002` ช่วง failover
- heartbeat: หน่วยความจำ GPU 1 21,896 MiB (10:41:57.275Z) → **1 MiB** (10:42:02.442Z) = 3.25 วินาทีหลังหยุด · util GPU 1 เป็น 0 ตั้งแต่บรรทัดนั้น · GPU 0 util 95–99% ตลอดช่วงที่เหลือ

## 5. หมายเหตุที่ต้องแจ้ง

**K4 · replica สำรองบน GPU 1 ระหว่าง c1 / c2**

- c1 และ c2 วัด GPU 0 อย่างเดียวตามโจทย์ แต่ K4 ต้องการให้ GPU ทั้ง 2 ใบใช้หน่วยความจำ ≥ 500 MB ในช่วง `load` · `cluster.sh start c1|c2` จึงเปิด vLLM สำรอง `127.0.0.1:8099` บน GPU 1 (โมเดล + LoRA ชุดเดียวกัน · `--max-num-seqs 8 --gpu-memory-utilization 0.45`) ซึ่ง **ไม่อยู่ใน upstream ของ `nginx_c1.conf` / `nginx_c2.conf`** (สคริปต์หยุดทันทีถ้าพบ `8099` ใน config) · `nginx_access.log` มี **0 บรรทัด** ของ `8099` (upstream ที่พบ: `8001` 44,573 · `8002` 19,665 · `8002, 8001` 10 บรรทัด) · heartbeat ช่วงวัดของ c1/c2 GPU 1 ใช้ 10,560 / 10,704 MiB util 0% ทุกบรรทัด → ค่าที่วัดของ c1/c2 มาจาก `8001` บน GPU 0 อย่างเดียว · `start c3` หยุด replica สำรองก่อน
- heartbeat ช่วง `load` มี 16 บรรทัดที่ GPU ทั้ง 2 ใบ < 500 MB (1 MiB) ทั้งหมดอยู่ระหว่างสลับแบบ (ปิด vLLM ชุดเดิมแล้วรอชุดใหม่โหลด: ต้นช่วง 10:05 · c1 → c2 · c2 → c3 ราว 10:26) ไม่อยู่ในช่วงวัดของขั้นใด · ช่วง `eval` มี 10 บรรทัดแรก (09:51:26–09:52:12) ก่อน vLLM โหลดเสร็จ

**GIF ของ GPU (960 × 720 · 10 fps · 19.5 s)**

- `gpu-load.gif` (2.90 MB) บันทึกระหว่าง c3 ขณะส่งชุดปกติผ่านเว็บ: ตัวนับ `/telemetry` ของ `8001` เพิ่มจาก 5 เป็น 37 และ `8002` จาก 5 เป็น 33 (ทั้ง 2 กลุ่มเพิ่ม)
- `gpu-failover.gif` (2.85 MB) บันทึกช่วงหยุด `8002`: `8002` เปลี่ยนเป็น `down` และค้างอยู่จนจบคลิป ขณะที่ตัวนับของ `8001` เพิ่มต่อ · **ข้อที่ต้องแจ้ง:** ไม่กี่วินาทีก่อนหยุด `8002` มี 1 ภาพที่ `8001` แสดง `down` ชั่วครู่ (จากบันทึกของ Playwright ที่ใช้ทำ GIF) เพราะหน้า `/telemetry` ตัดสินว่า upstream `down` เมื่อ **ไม่มีคำตอบจาก upstream นั้นเกิน 30 วินาที** ขณะที่ตัวอื่นยังตอบ (ภาระช่วงนั้นมาจาก `loadgen` ไม่ใช่จากเว็บ ตัวนับของ Dispatcher จึงไม่เพิ่มทุกวินาที) · ภาพถัดไป `8001` กลับเป็น `up` · ไม่ใช่การหยุดจริงของ `8001` (heartbeat GPU 0 util 95–99% และ `nginx_error.log` ไม่มีบรรทัดของ `8001` เลย) · หลักฐานหลักของ Failover คือ `failover_timeline.json` · `nginx_error.log` และ heartbeat ตามข้อ 4
