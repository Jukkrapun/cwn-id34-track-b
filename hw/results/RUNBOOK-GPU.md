# RUNBOOK-GPU · SupportTriage (แทร็ก B ข้อ 5 · `hw-34b-cy2t4i`)

ลำดับคำสั่งบนเครื่อง GPU ที่เช่า (Vast.ai · 1 เครื่อง · GPU รุ่นเดียวกัน 2 ใบ · VRAM ≥ 24 GB) ตั้งแต่เช่าจนลบเครื่อง
ซ้อมแล้วบนเครื่องเรา (ไม่มี GPU) วันที่ 19 ธ.ค. 2569 · ผลซ้อมอยู่ท้ายไฟล์

| ค่า | ใช้ |
|---|---|
| ป้ายเครื่อง (label · `tag`) | `hw-34b-cy2t4i` |
| nonce | `cy2t4i7na6m0` |
| SEED | `200011650` (`ai/train/common.py` assert ไว้แล้ว) |
| `--examinee` ของ recorder | `34b` |
| sha256 ของ `recorder.py` | `954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a` |
| SLO | p95 `ttft_ms` ≤ 2000 · p5 `speed_tps` ≥ 15.0 · error < 1% · `max_tokens` 256 |
| ค่าลับ | ทุกที่ที่เป็น `<PLACEHOLDER>` ให้พิมพ์เองใน shell ด้วย `read -rs` ห้ามเขียนลงไฟล์ใน repository ห้ามวางในเอกสารนี้ |

พอร์ตบนเครื่องเรา (8080 ของเครื่องเรามี container อื่นใช้อยู่ · ห้ามใช้)

| พอร์ตเครื่องเรา | ต่อไปที่ | ใช้ทำ |
|---|---|---|
| `18080` | เครื่องเช่า `127.0.0.1:8080` (NGINX) | เว็บโหมด GPU (C1) |
| `8865` | เครื่องเช่า `127.0.0.1:8765` (`dashboard/agent.py`) | Live Training Dashboard |
| `8870` | `dashboard/serve.py` บนเครื่องเรา | หน้า dashboard ที่ `capture.py` จับภาพ |

---

## 0 · ก่อนเช่า (เครื่องเรา · ไม่เสียเงิน)

1. commit และ push การแก้จากการซ้อมขึ้น `main` ก่อน (เครื่องเช่าจะ `git clone` โค้ดจาก GitHub)
2. ตรวจของที่ต้องมีในมือ

```bash
cd /d/Project/track-4-ai-vibe-codeing
sha256sum Teaching_CWN2026/05_Final_Homework/t0_kit/recorder.py          # ต้องเป็น 954d3c36…4f3a
grep hidden_eval_p05 Teaching_CWN2026/05_Final_Homework/t0_kit/SHA256SUMS.txt
sha256sum Teaching_CWN2026/05_Final_Homework/t0_kit/hidden_eval/hidden_eval_p05_supporttriage.zip
git -C final-homework/cwn-id34-track-b ls-remote origin evidence-live     # branch orphan มีอยู่แล้ว
```

3. มี fine-grained token `hw-evidence-34b` (เฉพาะ `cwn-id34-track-b` · Contents: Read and write · 7 วัน) อยู่ใน `D:\Project\track-4-ai-vibe-codeing\final-homework\.env` ชื่อ `GH_EVIDENCE_TOKEN_B` (ของแทร็ก A คือ `GH_EVIDENCE_TOKEN_A` ห้ามสลับ) · ห้ามพิมพ์ค่าออกจอ · บนเครื่องเช่าให้วางค่านี้ตอน `read -rs GH_EVIDENCE_TOKEN` ในข้อ 3
4. storage state ของ Playwright ที่ล็อกอิน Vast.ai แล้วอยู่ **นอก repository** ที่ `D:\Project\track-4-ai-vibe-codeing\final-homework\secrets\vast-state.json` (ตรวจแล้วว่าล็อกอินอยู่ · ห้าม commit · ห้ามคัดลอกขึ้นเครื่องเช่า)
5. บอก agent ที่รัน Playwright ใน repo นี้ให้หยุดก่อนช่วง `serve` เพราะต้องเปลี่ยน `hw/app/.env` เป็นโหมด GPU และรีสตาร์ต `web` ของ compose project `supporttriage34`

## 1 · เช่าเครื่อง (เครื่องเรา)

```bash
# ค้น 2 GPU ใบละ ≥ 24 GB · ตั้งเพดานราคา · เลือก offer ที่ถูกและ reliability สูง
vastai search offers 'num_gpus=2 gpu_ram>=24 reliability>0.98 inet_down>=200 disk_space>=120 dph_total<=1.2' -o 'dph_total'

# image ตระกูล pytorch/pytorch เท่านั้น (ห้าม vastai/pytorch: CUDA Error 804 บน GeForce)
# การ์ด RTX 5090 (Blackwell) ต้องใช้ image CUDA 12.8
vastai create instance <OFFER_ID> \
  --image pytorch/pytorch:2.8.0-cuda12.8-cudnn9-runtime \
  --disk 120 --label hw-34b-cy2t4i --ssh --direct

vastai show instances                     # รอ status = running · จด <INSTANCE_ID>
vastai ssh-url <INSTANCE_ID>              # ssh://root@<HOST>:<SSH_PORT>
```

เก็บ `vast_instance_start.json` แบบลบค่าลับ (ทำบนเครื่องเรา แล้วค่อย scp ขึ้นไปในข้อ 3)

```bash
vastai show instance <INSTANCE_ID> --raw > /tmp/vi_start.json
python -c "import json,sys;d=json.load(open(sys.argv[1]));[d.pop(k,None) for k in ('extra_env','jupyter_token','onstart','ssh_key')];json.dump(d,open(sys.argv[2],'w'),indent=2)" /tmp/vi_start.json vast_instance_start.json
grep -ciE 'github_pat_|hf_|api_key|token' vast_instance_start.json   # ต้องเป็น 0 (หรือเปิดดูว่าไม่ใช่ค่าลับ)
rm /tmp/vi_start.json
```

## 2 · ตรวจเครื่องก่อนทำอะไรต่อ (เครื่องเช่า · ช่วง `setup` ยังไม่เริ่ม)

```bash
ssh -p <SSH_PORT> root@<HOST>
nvidia-smi                                                       # 2 ใบ รุ่นเดียวกัน ใบละ ≥ 24 GB
python3 -c "import torch;print(torch.cuda.is_available(), torch.cuda.device_count())"   # ต้องได้: True 2
df -h ~ ; nproc ; free -g
```

ไม่ได้ `True 2` → ลบเครื่องทันที เช่าใหม่ (ยังไม่เปิด recorder จึงไม่มีหลักฐานเสีย) · บันทึกแถวนี้แยกใน `cost.md`

## 3 · เปิด recorder เป็นงานแรก (เครื่องเช่า)

ส่งไฟล์จากเครื่องเรา (Git Bash)

```bash
cd /d/Project/track-4-ai-vibe-codeing
scp -P <SSH_PORT> Teaching_CWN2026/05_Final_Homework/t0_kit/recorder.py \
    Teaching_CWN2026/05_Final_Homework/t0_kit/hidden_eval/hidden_eval_p05_supporttriage.zip \
    final-homework/cwn-id34-track-b/vast_instance_start.json root@<HOST>:~/
```

บนเครื่องเช่า

```bash
echo "954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a  recorder.py" | sha256sum -c -   # ต้อง OK
read -rs GH_EVIDENCE_TOKEN && export GH_EVIDENCE_TOKEN          # วางค่า GH_EVIDENCE_TOKEN_B <PLACEHOLDER> แล้ว Enter (ไม่แสดงบนจอ)
git clone --branch evidence-live --single-branch \
  https://x-access-token:${GH_EVIDENCE_TOKEN}@github.com/Jukkrapun/cwn-id34-track-b.git ~/evidence
mkdir -p ~/hw/results && echo setup > ~/hw/PHASE
nohup python3 ~/recorder.py --nonce cy2t4i7na6m0 --examinee 34b \
  --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE > ~/recorder.log 2>&1 &
echo $! > ~/recorder.pid
sleep 15; head -3 ~/recorder.log          # บรรทัดแรกต้องไม่ใช่ instance_id=None · ต้องมี push: ok
cp ~/vast_instance_start.json ~/evidence/evidence/live/
```

ถ้าบรรทัดแรกเป็น `instance_id=None` → `kill $(cat ~/recorder.pid)` แล้วเปิดใหม่พร้อม `--instance-id <INSTANCE_ID>`

## 4 · ช่วง `setup` (เป้า ≤ 15 นาที)

```bash
# PHASE = setup อยู่แล้ว
apt-get update && apt-get install -y --no-install-recommends nginx ffmpeg git curl procps util-linux unzip
git clone https://github.com/Jukkrapun/cwn-id34-track-b.git ~/cwn
APP=~/cwn/hw/app

# vLLM ก่อน (มันกำหนดรุ่น torch และดึง transformers 5) แล้วค่อยไลบรารีเทรน · ห้าม upgrade torch ทับ
pip install vllm
pip install peft bitsandbytes datasets accelerate matplotlib
pip freeze > ~/hw/env-freeze.txt          # นอก results/ · เก็บไว้ใส่ train-config/SERVING.md
python3 -c "import torch,vllm,transformers,peft,bitsandbytes as b;print(torch.__version__,torch.cuda.is_available(),torch.cuda.device_count(),vllm.__version__,transformers.__version__,peft.__version__,b.__version__)"
# ต้องยังเป็น True 2 · ถ้า pip install vllm ล้มหรือ import ไม่ได้: pip install "vllm==0.11.0" แล้วตรวจใหม่

# ชุดวัดผลลับ (inputs เท่านั้น · อยู่นอก results/ · ไม่ commit)
mkdir -p ~/hw && unzip -oq ~/hidden_eval_p05_supporttriage.zip -d ~/hw/ && ls ~/hw/hidden_eval | wc -l   # 201 (200 + manifest.csv)

# แบ่งข้อมูล + ดาวน์โหลดโมเดลไว้ก่อน (ให้ช่วง train ไม่เสียเวลาโหลด)
read -rs HF_TOKEN && export HF_TOKEN        # <PLACEHOLDER> · Dataset และโมเดลเป็น public ไม่ใส่ก็ได้
cd $APP/ai/train && python3 prepare_data.py --download-model
#   → ~/hw/results/train/{split.json,DATA-CARD.md,prompt.md} · ~/hw/data/{train,val}.jsonl
#   ต้องเห็น train=8000 val=800 · ไม่มีแถว i mod 10 = 9 (สคริปต์หยุดเองถ้ามี)
```

**ตรวจ QLoRA + vLLM + LoRA ก่อนเข้าช่วง train** (ของที่ซ้อมบน CPU ไม่ได้ · ~6 นาที · ไฟล์ลง `~/hw/dryrun/` ไม่ใช่ `results/`)

```bash
cd $APP/ai/train
python3 train.py --dry-run          # QLoRA 4-bit จริงบน GPU 0 · 5 step · ต้องจบด้วย DONE และมี ~/hw/dryrun/train/weights/adapter/
# vLLM + LoRA ตัวเดียวบน GPU 1 ตรง ๆ (ไม่ผ่าน cluster.sh เพื่อไม่ให้มีบรรทัดใน results/serving/nginx_access.log)
CUDA_VISIBLE_DEVICES=1 vllm serve Qwen/Qwen3-4B-Instruct-2507 --host 127.0.0.1 --port 8002 \
  --enable-lora --lora-modules trained=$HOME/hw/dryrun/train/weights/adapter --max-lora-rank 64 \
  --max-model-len 4096 --max-num-seqs 256 --gpu-memory-utilization 0.90 > ~/vllm-check.log 2>&1 &
until curl -fs 127.0.0.1:8002/v1/models; do sleep 5; done; echo     # ต้องเห็นทั้ง Qwen/Qwen3-4B-Instruct-2507 และ trained
curl -sN 127.0.0.1:8002/v1/chat/completions -H 'Content-Type: application/json' -d '{"model":"trained","messages":[{"role":"user","content":"where is my refund"}],"stream":true,"temperature":0,"max_tokens":32,"logprobs":true,"top_logprobs":1,"stream_options":{"include_usage":true}}' | tail -3
#   ต้องมี chunk ที่มี "logprobs":{"content":[...]} · มี "usage" · จบด้วย data: [DONE]
pkill -f 'vllm serve' ; sleep 5 ; pkill -9 -f 'VLLM::' ; nvidia-smi        # GPU ทั้ง 2 ใบต้องว่าง (EngineCore ค้างได้)
```

ถ้า vLLM ไม่ยอมโหลด adapter เพราะ key ใหม่ใน `adapter_config.json` ของ peft รุ่นใหม่ → ดู "ถ้า X ล้ม" ข้อ 5

## 5 · Live Training Dashboard + timelapse (เริ่มก่อน `echo train`)

เครื่องเช่า

```bash
nohup python3 ~/cwn/hw/app/dashboard/agent.py --port 8765 > ~/dashboard-agent.log 2>&1 &
```

เครื่องเรา (Git Bash · 3 หน้าต่าง)

```bash
ssh -N -L 8865:127.0.0.1:8765 -L 18080:127.0.0.1:8080 -p <SSH_PORT> root@<HOST>
python hw/app/dashboard/serve.py --port 8870 --agent http://127.0.0.1:8865
python hw/app/dashboard/capture.py --dashboard-url http://127.0.0.1:8870/ \
  --storage-state "D:/Project/track-4-ai-vibe-codeing/final-homework/secrets/vast-state.json" \
  --remote root@<HOST> --ssh-port <SSH_PORT>
```

- เปิด http://127.0.0.1:8870/ ดูว่า 4 ช่องขึ้นครบ · ช่อง 1 เบลออีเมล ยอดเงิน key แล้ว · มุมขวาบนเป็น `SETUP`
- `capture.py` จับเฉพาะช่วง `train` และ `eval` ตาม `~/hw/PHASE` · ภาพ ~66 KB (เพดาน 150 KB) · scp ขึ้น `~/evidence/evidence/live/timelapse/frames/` ทันที · ปล่อยเปิดจนจบช่วง `eval`
- ถ้าเครื่องเราไม่มี `playwright` ใน python: `pip install playwright && python -m playwright install chromium`

## 6 · ช่วง `train` (≤ 60 นาที · สคริปต์หยุดเองที่ 55 นาที)

```bash
cd ~/cwn/hw/app/ai/train
nvidia-smi --query-gpu=index,memory.used --format=csv     # ทั้ง 2 ใบว่าง (< 500 MiB)
echo train > ~/hw/PHASE && python3 train.py 2>&1 | tee ~/train.out && echo eval > ~/hw/PHASE
```

- นาฬิกางบเวลาของ `train.py` เริ่มจาก mtime ของ `~/hw/PHASE` (= เวลาที่เขียน `train`) · หยุดเทรนเมื่อ elapsed + เวลาวัด val + 2 นาที เกิน 55 นาที แล้ววัด val เลือก checkpoint ทำ `adapter.tar.gz` ให้จบก่อน 55 นาที
- ค่าเริ่มต้น: QLoRA NF4 · r 16 · α 32 · lr 2e-4 · 2 epoch · batch 16 (8 × 2) · max_len 512 · วัด val ทุก epoch (800 แถว)
  ซ้อมบน CPU: 313 token ต่อแถวโดยเฉลี่ย ไม่มีแถวถูกตัด · คาด 2 epoch ≈ 25–45 นาทีบน 4090 (ถ้า log บอกว่า epoch 1 เกิน 25 นาที สคริปต์จะหยุดกลาง epoch 2 เอง ไม่ต้องทำอะไร)
- ระหว่างเทรนดู `tail -f ~/train.out` และ dashboard · ห้ามเปิด vLLM ระหว่างนี้
- `train.py` ล้มกลางทาง → แก้แล้วรัน `python3 train.py ... && echo eval > ~/hw/PHASE` ซ้ำได้เลย **ห้ามเขียน `echo train` ใหม่** (งบนับต่อจากเวลาเดิม · ช่วง train ของ K5 ต้องไม่เกิน 60 นาที)
- ได้ (ใน `~/hw/results/train/`): `train-log.csv` · `val-log.csv` · `train-config.json` · `model-card.json` · `curves.png` · `progress.json` · `weights/adapter/` · `weights/adapter.tar.gz`

## 7 · ช่วง `eval` (M3 + C2 · เป้า ≤ 35 นาที · ต้อง ≤ 60 นาที)

```bash
# PHASE = eval แล้วจากคำสั่งข้อ 6
read -rs AI_API_KEY && export AI_API_KEY                         # <PLACEHOLDER> ตัวอักษร A-Z a-z 0-9 . _ ~ + / - เท่านั้น
( umask 077; printf '%s' "$AI_API_KEY" > ~/hw/.ai_api_key )      # นอก results/ · ไม่ commit
cd ~/cwn/hw/app
bash ai/serve/cluster.sh start c3            # vLLM 2 replica (GPU0:8001 · GPU1:8002) + NGINX :8080 · รอจนขึ้น "c3 ready"
bash ai/serve/cluster.sh status              # profile c3 · upstreams 127.0.0.1:8001 127.0.0.1:8002 · replica 2 ตัว role=upstream up
nvidia-smi                                   # ทั้ง 2 ใบใช้หน่วยความจำ ~90%
python3 ai/train/eval_val.py                 # M3 → ~/hw/results/train/val_predictions.jsonl + val_metrics.json (800 × 2 คำขอ)
python3 ai/eval/eval_hidden.py --hidden-dir ~/hw/hidden_eval    # C2 → ~/hw/results/quality/{baseline_predictions,predictions}.jsonl + manifest.csv
python3 ai/eval/eval_hidden.py --hidden-dir ~/hw/hidden_eval --check   # 200/200 ไม่ซ้ำ · OK ทั้ง 2 ไฟล์
```

- ทุกคำขอผ่าน NGINX `127.0.0.1:8080` · พร้อมกัน 4 · ตามลำดับ ORDER · 1 คำขอต่อ 1 รายการ · สคริปต์ปฏิเสธการส่งซ้ำเอง
- ล้มกลางทาง → รันคำสั่งเดิมพร้อม `--resume` (รายการที่ส่งไปแล้วแต่ไม่มีผลจะถูกบันทึกเป็น error `not_recorded` ไม่ส่งซ้ำ)
- ดูผล validation: `python3 ai/train/eval_val.py --metrics-only` → ตาราง baseline / trained (ใช้เขียน `COMPARE.md`)

## 8 · ช่วง `serve` (C1 · เป้า 20 นาที)

เครื่องเช่า: `echo serve > ~/hw/PHASE` (ระบบ c3 ยังเปิดอยู่จากข้อ 7)

เครื่องเรา: แก้ `hw/app/.env` (ไฟล์นี้ไม่ commit) แล้วรีสตาร์ตเว็บ

```bash
# hw/app/.env
AI_MODE=gpu
AI_BASE_URL=http://host.docker.internal:18080
AI_API_KEY=<PLACEHOLDER>
AI_MODEL=trained
VAST_INSTANCE_ID=<INSTANCE_ID>
SESSION_SECRET=<PLACEHOLDER>
```

```bash
cd hw/app && docker compose up -d web
docker compose exec web node -e "fetch(process.env.AI_BASE_URL+'/v1/models',{headers:{Authorization:'Bearer '+process.env.AI_API_KEY}}).then(r=>r.text()).then(console.log)"
#   ต้องเห็น Qwen/Qwen3-4B-Instruct-2507 และ trained (ถ้าเชื่อมไม่ได้: ssh tunnel ใช้ -L 0.0.0.0:18080:127.0.0.1:8080)
# 10 รายการแรกของ ORDER (ข้อความจาก hidden_eval ใช้บนเครื่องเรา → เว็บ → เครื่องเช่าเท่านั้น)
python -c "import sys;sys.path.insert(0,'hw/app/ai/eval');import hidden_set as H;o,t,_=H.load_hidden(sys.argv[1]);print('\n'.join(t[i] for i in o[:10]))" <โฟลเดอร์ hidden_eval บนเครื่องเรา>
```

- ล็อกอิน `staff1` → วางข้อความ 10 บรรทัดใน `/submit` → อัด `evidence/gif/gpu-e2e.gif` (เห็น `build-stamp` ที่มี `hw-34b-cy2t4i` · `gpu` · commit สั้น · instance id · เวลา UTC และหน้า `/telemetry` upstream 2 แถว `up`)
- เขียน `hw/results/deploy/E2E.md` จาก `data-request-id` · `data-upstream` · `data-status` ของ 10 แถว แล้วตรวจกับล็อกบนเครื่องเช่า: `grep -c -f <ไฟล์ request_id 10 บรรทัด> ~/hw/results/serving/nginx_access.log` ต้องได้ ≥ 10 และมีทั้ง `:8001` และ `:8002`

## 9 · ช่วง `load` (C3 · เป้า 45 นาที)

**K4 กับ c1/c2:** K4 ต้องการให้ GPU ทั้ง 2 ใบใช้หน่วยความจำ ≥ 500 MB ในช่วง `eval` และ `load` (ไม่ชัดว่าทุกบรรทัดของ heartbeat หรือไม่) แต่ c1/c2 ใช้แค่ GPU 0
`cluster.sh start c1|c2` จึงเปิด **replica สำรอง (standby) บน GPU 1 พอร์ต 8099** ด้วยโมเดล + LoRA ชุดเดียวกัน (`--max-num-seqs 8 --gpu-memory-utilization 0.45` ≈ 10.8 GB บนการ์ด 24 GB · ปรับด้วย `GPU1_STANDBY_UTIL`)
- 8099 ไม่อยู่ใน upstream ของ NGINX ใด (สคริปต์ตรวจแล้วหยุดถ้าอยู่) จึงไม่มีคำขอไปถึง · ซ้อมแล้วล็อกมี 0 บรรทัดของ `:8099`
- `start c3` หยุด standby ก่อน (c3 ไม่มี standby) · `kill-gpu1` และ failover ทำเหมือนเดิม (หยุดเฉพาะ 8002)
- replica ของ c2 บน GPU 0 (`--max-num-seqs 256 --gpu-memory-utilization 0.90`) ไม่เปลี่ยน เพราะ standby อยู่คนละการ์ด
- ปิด standby: `GPU1_STANDBY=0` · ดูสถานะทุกครั้งหลัง start: `bash ai/serve/cluster.sh status` (อ่านอย่างเดียว)
- ใน `SERVING.md` ให้เขียนว่า c1/c2 มี standby บน GPU 1 :8099 ที่ไม่รับคำขอ (มีไว้เพื่อ K4 เท่านั้น ไม่มีผลต่อความจุของ c1/c2 · ยืนยันได้จาก `nginx_access.log` ที่ไม่มี :8099)

**ตรวจครั้งแรกบนเครื่องเช่า (ครั้งเดียว ก่อนรัน loadgen c1):**

```bash
echo load > ~/hw/PHASE
cd ~/cwn/hw/app
bash ai/serve/cluster.sh start c1 && bash ai/serve/cluster.sh status   # replica 8001 gpu=0 role=upstream · 8099 gpu=1 role=standby · upstreams 127.0.0.1:8001 เท่านั้น
nvidia-smi --query-gpu=index,memory.used --format=csv                   # GPU 1 ต้อง ≥ 500 MiB (คาด ~10,000 MiB)
```

ไม่ถึง 500 MiB หรือ standby ล้ม (ดู `~/hw/results/serving/vllm_8099.log`) → ลอง `GPU1_STANDBY_UTIL=0.55` · ถ้ายังไม่ขึ้น ใช้ `GPU1_STANDBY=0` แล้วรายงานใน `SERVING.md` ว่า GPU 1 ว่างช่วง c1/c2

```bash
echo load > ~/hw/PHASE
cd ~/cwn/hw/app
python3 ai/loadgen/loadgen.py --config c1 --start-cluster 2>&1 | tee ~/load_c1.out   # 1 replica GPU0 · --max-num-seqs 1 (+ standby GPU1:8099)
bash ai/serve/cluster.sh status
python3 ai/loadgen/loadgen.py --config c2 --start-cluster 2>&1 | tee ~/load_c2.out   # 1 replica GPU0 · --max-num-seqs 256 (+ standby GPU1:8099)
bash ai/serve/cluster.sh status
python3 ai/loadgen/loadgen.py --config c3 --start-cluster 2>&1 | tee ~/load_c3.out   # 2 replica · least_conn (ไม่มี standby)
bash ai/serve/cluster.sh status
grep -c ':8099' ~/hw/results/serving/nginx_access.log                                # ต้องเป็น 0
python3 ai/loadgen/summarize.py --print
```

- ถ้า `start c1` จาก `--start-cluster` ทับระบบ c1 ที่เปิดไว้ตอนตรวจครั้งแรก ไม่เป็นไร (สคริปต์หยุดของเดิมก่อนเปิดใหม่ · เสีย ~2–4 นาที) หรือรัน `loadgen.py --config c1` โดยไม่ใส่ `--start-cluster`
- ทุกขั้น: warm-up 10 s + วัด 60 s · N = 1, 2, 4, …, 512 · หยุดเมื่อไม่ผ่าน SLO 2 ขั้นติดกัน (สคริปต์ทำเอง) · เปลี่ยนแบบ = รีสตาร์ต vLLM (~2–4 นาที)
- ระหว่าง c3 อัด `gpu-load.gif` ของหน้า `/telemetry`: ส่งชุดปกติ 30 รายการผ่านเว็บ (ข้อความทั่วไป) ให้ตัวนับทั้ง 2 กลุ่มเพิ่ม · **ห้ามส่งผ่านเว็บระหว่างสลับ c1 → c2 → c3** (vLLM ปิดอยู่ รายการจะเป็น `ERROR`)
- ห้ามรันขั้นเดิมซ้ำโดยไม่จำเป็น (รอบซ้ำเป็น `run` 2 · `hw_checker` ใช้รอบแรก) · ถ้า process ตายกลางแบบ ให้รันต่อด้วย `--levels <ขั้นที่เหลือ>`
- ผล: `~/hw/results/serving/{loadgen_raw.jsonl,summary.json,nginx_access.log,nginx_error.log,nginx.conf,nginx_c1.conf,nginx_c2.conf}`

## 10 · ช่วง `failover` (C4 · เป้า 5 นาที)

```bash
echo failover > ~/hw/PHASE
cd ~/cwn/hw/app                          # c3 ยังเปิดอยู่จากข้อ 9
python3 ai/loadgen/failover.py 2>&1 | tee ~/failover.out
#   N_f = max(1, ⌊ความจุ c3 × 0.5⌋) จาก loadgen_raw.jsonl · 90 s · วินาทีที่ 30 รัน cluster.sh kill-gpu1 (KILL vLLM + EngineCore ของ 8002)
grep -n '8002' ~/hw/results/serving/nginx_error.log | tail -3     # ต้องมี connect() failed ภายใน 10 s หลัง stop_utc
nvidia-smi --query-gpu=index,memory.used --format=csv              # GPU 1 หน่วยความจำลดลง
python3 ai/loadgen/summarize.py --print
```

- อัด `gpu-failover.gif` ช่วงวินาทีที่ 25–45 ของหน้า `/telemetry` (ส่งชุด 20–30 รายการผ่านเว็บก่อนวินาทีที่ 25 เพื่อให้กลุ่ม GPU 1 เปลี่ยนเป็น `down` และกลุ่ม GPU 0 ยังรับงาน)
- ช่วงนับของ summary: `t_start` ใน [0,30) · [30,40) · [40,90) วินาที (คำขอที่เริ่มก่อนวินาทีที่ 30 แต่จบหลังหยุด upstream นับเป็น [30,40)) · ผ่านเมื่อ error ของ [40,90) = 0
- จบแล้ว: `bash ai/serve/cluster.sh stop`

## 11 · ช่วง `teardown` (เป้า 15 นาที)

เครื่องเช่า

```bash
bash ~/cwn/hw/app/dashboard/make_timelapse.sh        # → ~/evidence/evidence/live/timelapse/{train,eval}.mp4 (≤ 10 MB · ≤ 180 ภาพ)
echo teardown > ~/hw/PHASE
ls -la ~/hw/results/train/weights/adapter.tar.gz      # ต้องอยู่ก่อน teardown (sha256 อยู่ใน heartbeat · K5)
```

เครื่องเรา

```bash
vastai show instance <INSTANCE_ID> --raw > /tmp/vi_end.json
python -c "import json,sys;d=json.load(open(sys.argv[1]));[d.pop(k,None) for k in ('extra_env','jupyter_token','onstart','ssh_key')];json.dump(d,open(sys.argv[2],'w'),indent=2)" /tmp/vi_end.json vast_instance_end.json
scp -P <SSH_PORT> vast_instance_end.json root@<HOST>:~/evidence/evidence/live/
# คัดลอกผลกลับ (ห้ามแก้ไฟล์ · ไม่เอา weights/adapter/ · vllm_*.log ไม่ต้อง commit)
ssh -p <SSH_PORT> root@<HOST> "cd ~/hw && tar czf ~/results.tgz results"
scp -P <SSH_PORT> root@<HOST>:~/results.tgz ./results-gpu.tgz
scp -P <SSH_PORT> root@<HOST>:~/hw/results/train/weights/adapter.tar.gz ./adapter.tar.gz     # asset ของ Release
mkdir results-gpu && C:/Windows/System32/tar.exe -xzf results-gpu.tgz -C results-gpu         # GNU tar อ่าน C: ผิด
```

เครื่องเช่า: ปิด recorder แล้วรอ push รอบสุดท้าย

```bash
kill $(cat ~/recorder.pid)                            # ห้าม kill -9
tail -f ~/recorder.log                                # รอจนขึ้น: exit on signal ... final_push=ok
```

ตรวจบน GitHub ว่า commit ล่าสุดของ `evidence-live` มี heartbeat ช่วง `teardown` แล้วค่อยลบเครื่อง

```bash
vastai destroy instance <INSTANCE_ID>
(date -u +%Y-%m-%dT%H:%M:%SZ; vastai show instances) > instances_empty.txt   # บรรทัดแรก = เวลา UTC · ต้องไม่มี hw-34b-cy2t4i
```

ภายใน 60 นาทีหลังลบ: อัด `vast_backcheck.mp4` ด้วย Playwright + storage state `D:\Project\track-4-ai-vibe-codeing\final-homework\secrets\vast-state.json` และ `hw/app/dashboard/blur.js` (Billing ที่เห็นแถว `hw-34b-cy2t4i` → Instances ว่าง · เบลออีเมล ยอดเงิน key · มุมจอมีนาฬิกา UTC + nonce) · 1–24 ชั่วโมงหลังลบ: export `vast_billing.csv` → push ไฟล์ปิดงาน 4 ไฟล์ขึ้น `evidence-live` จากเครื่องเรา → ลบ token `hw-evidence-34b` → เขียน `results/cost.md` → ติด tag `hw-final` และ `gh release create hw-final adapter.tar.gz --title hw-final --notes "weights"`

## 12 · ไฟล์ผลอยู่ที่ไหน

| ไฟล์ | บนเครื่องเช่า (เขียนขณะรัน) | ช่วง | ใน repository (`main`) |
|---|---|---|---|
| `split.json` · `DATA-CARD.md` · `prompt.md` | `~/hw/results/train/` | setup | `hw/results/train/` |
| `train-log.csv` · `val-log.csv` · `train-config.json` · `model-card.json` · `curves.png` | `~/hw/results/train/` | train | `hw/results/train/` |
| `adapter.tar.gz` (+ `adapter/`) | `~/hw/results/train/weights/` | train | Release `hw-final` เท่านั้น (gitignore) |
| `val_predictions.jsonl` · `val_metrics.json` | `~/hw/results/train/` | eval | `hw/results/train/` |
| `baseline_predictions.jsonl` · `predictions.jsonl` · `manifest.csv` | `~/hw/results/quality/` | eval | `hw/results/quality/` |
| `nginx_access.log` · `nginx_error.log` · `nginx.conf` · `nginx_c1.conf` · `nginx_c2.conf` | `~/hw/results/serving/` | eval → failover | `hw/results/serving/` (เกิน 50 MB → `.gz`) |
| `loadgen_raw.jsonl` · `summary.json` | `~/hw/results/serving/` | load | `hw/results/serving/` |
| `failover_timeline.json` | `~/hw/results/serving/` | failover | `hw/results/serving/` |
| `heartbeat.jsonl` · `vast_instance_*.json` · `timelapse/` | `~/evidence/evidence/live/` | ทุกช่วง | branch `evidence-live` |
| API key | `~/hw/.ai_api_key` · `/etc/nginx/hw_auth.map` | — | **ไม่มีทางเข้า repository** |
| ข้อมูลเทรน · ชุดวัดผลลับ | `~/hw/data/` · `~/hw/hidden_eval/` | — | **ไม่ commit** (มีแค่ `manifest.csv`) |

## 13 · งบเวลาและค่าเช่า

| ช่วง | เป้า | เพดาน |
|---|---|---|
| ตรวจเครื่อง + recorder | 10 นาที | — |
| `setup` (pip vllm · ข้อมูล · โมเดล 8 GB · dry-run QLoRA + vLLM) | 20 นาที | 30 นาที |
| `train` | 35–50 นาที | 55 นาที (สคริปต์) · 60 นาที (กติกา) |
| `eval` (start c3 · M3 1,600 คำขอ · C2 400 คำขอ) | 30 นาที | 60 นาที |
| `serve` (C1 · GIF) | 20 นาที | — |
| `load` (c1 · c2 · c3 + สลับ 3 ครั้ง · ตรวจ standby ครั้งแรก) | 50 นาที | 65 นาที |
| `failover` | 5 นาที | — |
| `teardown` (timelapse · คัดลอก · final push) | 15 นาที | — |
| **รวม** | **≈ 3.3 ชั่วโมง** | ≈ 4 ชั่วโมง |

standby บน GPU 1 ไม่เพิ่มค่าเช่า (คิดราคาต่อเครื่อง 2 GPU อยู่แล้ว) · เพิ่มแค่การโหลดโมเดลบน GPU 1 คู่กับ GPU 0 ตอน start c1/c2 (โหลดพร้อมกัน · เวลาเกือบเท่าเดิม) และหน่วยความจำ GPU 1 ≈ 0.45 × VRAM ช่วง c1/c2 · replica ของ c2 บน GPU 0 ยังใช้ 0.90 ของ GPU 0 เหมือนเดิม

ประมาณ **3–4 machine-hours** · 2× RTX 4090 ราว $0.8–1.0/ชม. → **≈ $3–4** (ยังไม่รวม disk · เผื่อ 15% สำหรับเครื่องที่เปิดไม่ขึ้น)

## 14 · ถ้า X ล้ม

| อาการ | ทำอะไร |
|---|---|
| 1. `torch.cuda` ไม่ได้ `True 2` | ลบเครื่อง เช่าใหม่ (ยังไม่เปิด recorder) · ห้ามใช้ image `vastai/pytorch` |
| 2. recorder `instance_id=None` หรือ push ล้ม | `kill <pid>` แล้วเปิดใหม่พร้อม `--instance-id <INSTANCE_ID>` · push ล้ม = token ผิดสิทธิ์ (ต้อง Contents: Read and write เฉพาะ repo นี้) · recorder ลองใหม่ทุก 60 s เอง |
| 3. `pip install vllm` เปลี่ยน torch แล้ว CUDA ใช้ไม่ได้ | `pip install "vllm==0.11.0"` (ดึง torch ที่เข้าคู่กันมาเอง) แล้วติดตั้ง `peft bitsandbytes` ใหม่ · ตรวจ `True 2` อีกครั้ง |
| 4. `train.py --dry-run` ล้มที่ bitsandbytes | `pip install -U bitsandbytes` · ถ้ายังล้ม เทรนแบบ LoRA bf16 ไม่ quantize: `python3 train.py --no_4bit` (method จะเป็น `lora` ใน `train-config.json` · ใช้ VRAM ~20 GB · ลด `--micro_batch 4 --grad_accum 4`) |
| 5. vLLM ไม่โหลด adapter (error เรื่อง key ใน `adapter_config.json`) | ลบ key ที่เป็น `null` ออกจาก `adapter_config.json` ด้วย python ทั้ง `weights/adapter/` (ทำก่อน teardown · แล้วสร้าง `adapter.tar.gz` ใหม่ด้วย `python3 -c "import sys;sys.path.insert(0,'.');import train;train.make_tar(...)"` จาก `ai/train/` และแก้ `model-card.json` ให้ sha256 ตรง) · ทางที่ดีกว่าคือเจอในขั้น dry-run ข้อ 4 แล้วแก้ก่อนเทรนจริง |
| 6. CUDA OOM ตอนเทรน | ลด `--micro_batch 4 --grad_accum 4` (batch เท่าเดิม 16) · รันซ้ำทันทีโดยไม่เขียน `echo train` ใหม่ |
| 7. เทรนช้า (epoch 1 > 25 นาที) | ปล่อยไว้ สคริปต์หยุดเองตามงบ แล้วเลือก checkpoint จาก val · อย่าหยุดด้วยมือ |
| 8. `cluster.sh start` ค้าง / `vLLM exited` | ดู `~/hw/results/serving/vllm_8001.log` (หรือ `vllm_8099.log` ของ standby → `GPU1_STANDBY=0` ได้) · มัก OOM จาก EngineCore ค้าง: `bash ai/serve/cluster.sh stop; pkill -9 -f 'VLLM::'; nvidia-smi` แล้ว start ใหม่ · ลด `--max-model-len` ได้ถึง 2048 (prompt ~250 token + คำตอบ ≤ 256) |
| 9. `NGINX model check failed` | key มีตัวอักษรต้องห้าม หรือ `/etc/nginx/hw_auth.map` ไม่ถูกเขียน · ตั้ง `AI_API_KEY` ใหม่เป็นตัวอักษร/ตัวเลขล้วน |
| 10. eval ตายกลางทาง | รันคำสั่งเดิม + `--resume` (ไม่ส่งซ้ำ) · ห้ามลบไฟล์ผลแล้วรันใหม่ |
| 11. ไม่มีขั้นใดผ่าน SLO ใน c1 | ปกติไม่เสียคะแนน (ความจุ = 0 แล้วรายงานตรง) · ถ้า c3 ความจุ 0 → failover ใช้ N_f = 1 เอง |
| 12. เว็บใน Docker ต่อ `host.docker.internal:18080` ไม่ได้ | เปิด tunnel ใหม่ด้วย `-L 0.0.0.0:18080:127.0.0.1:8080` แล้วทดสอบด้วยคำสั่ง `docker compose exec web node -e …` ในข้อ 8 |
| 13. failover แล้ว error ใน [40,90) > 0 | ห้ามรันซ้ำเพื่อเอาผลดี (รอบแรกเป็นของที่ตรวจ) · รายงานตามจริงใน `SERVING.md` |
| 14. ภาพ timelapse ไม่ถึงเครื่องเช่า | ดู log ของ `capture.py` (`⚠ ส่ง ... ไม่สำเร็จ`) · ตรวจ tunnel/ssh key · ภาพที่ถึงช้ากว่า 60 s ไม่อยู่ในโซ่ |
| 15. ใกล้หมดเวลา | ลำดับความสำคัญ: train → C2 eval → load c3 → failover → c1/c2 → C1 GIF |

## 15 · ผลการซ้อม (19 ธ.ค. 2569 · เครื่องเรา ไม่มี GPU)

| สคริปต์ | ซ้อมอย่างไร | ผล |
|---|---|---|
| `prepare_data.py` | Dataset จริง (revision `430d1a8…`) · HW_DIR ชั่วคราว | 8,000 / 800 · ไม่มีแถว i mod 10 = 9 · ข้อความไม่ซ้ำกับชุดวัดผลลับ 200 ข้อ (ทั้ง sha256 และหลัง normalize) |
| `train.py` | `--no_4bit` กับ Qwen3 จิ๋วแบบสุ่ม (tokenizer จริง) บน CPU · transformers 5.27 · peft 0.22 | dry-run ครบทุกไฟล์ · โหมดเต็ม 8,000 แถวหยุดตามงบเวลาที่ผูกกับ mtime ของ `PHASE` ได้ถูก · QLoRA 4-bit ซ้อมไม่ได้ (ต้อง CUDA) → ข้อ 4 |
| `eval_val.py` · `eval_hidden.py` | NGINX จริง 1.26 + `cluster.sh` จริง + vLLM จำลอง (ใน container) | 1,600 + 400 คำขอ · ครบ manifest ไม่ซ้ำ · `answer` คำนวณซ้ำจาก `raw` ตรง · `request_id` พบใน `nginx_access.log` 1:1 · `x_upstream` ตรง · กระจาย 8001/8002 50:50 |
| `loadgen.py` · `summarize.py` · `failover.py` | เหมือนกัน · protocol เต็ม 10 + 60 s · `--start-cluster` สลับ c1 → c2 → c3 | 32,172 คำขอ · ความจุ (vLLM จำลอง) c1 4 · c2 64 · c3 128 · หยุดตามกติกา 2 ขั้นติดกันทุกแบบ · ค่าใน `summary.json` ตรงกับที่คำนวณซ้ำอิสระทุกขั้น · failover N_f 64 หยุด 8002 ที่ 30.00 s · error 0 / 32 / 0 (32 = สตรีมที่ค้างบน 8002 · stream_broken) · `nginx_error.log` มี connect() failed ของ 8002 · ทุก `request_id` พบใน log 1:1 · \|t_end − $msec\| ≤ 2 s ทุกบรรทัด |
| `cluster.sh` standby (แก้ตามคำขอ) | container ใหม่ · start c1 → c2 → c3 → kill-gpu1 → `GPU1_STANDBY=0` start c1 → stop | upstream ของ c1/c2/c3 ไม่เปลี่ยน · 8099 (GPU 1 · role standby) ขึ้นช่วง c1/c2 · c3 หยุด standby · kill-gpu1 หยุดเฉพาะ 8002 · ล็อกมี 0 บรรทัดของ :8099 · `stop` ไม่เหลือ vLLM |
| `recorder.py` (ไม่แก้) | รันกับ bare repo ในเครื่อง 25 s | heartbeat มี sha256 ของทุกไฟล์ใต้ `results/` (รวม `weights/adapter.tar.gz`) · push ok · `exit on signal 15 final_push=ok` |
| `dashboard/` | agent + serve + `capture.py` (Playwright) + `make_timelapse.sh` | ภาพ 1280 × 720 ~66 KB · จังหวะ 20 s · mp4 สร้างได้ |
| vLLM จริง | ซ้อมไม่ได้ | ข้อ 4 (dry-run QLoRA + vLLM + LoRA) |
