# Live Training Dashboard (`hw-34b-cy2t4i`)

หน้า 1280 × 720 · 4 ช่อง ตามขั้นที่ 4 ของโจทย์กลาง · จับภาพทุก 20 วินาทีตลอดช่วง `train` และ `eval`

| ช่อง | เนื้อหา | มาจาก |
|---|---|---|
| 1 ซ้ายบน | หน้า Instances ของ Vast.ai (ป้ายเครื่อง · จำนวน GPU · uptime · ค่าเช่าต่อชั่วโมง) | `capture.py` เปิดด้วย storage state ของตัวเอง ฉีด `blur.js` เบลออีเมล ยอดเงิน API key แล้วตรวจก่อนจับทุกภาพ |
| 2 ขวาบน | `nvidia-smi` ของ GPU 2 ใบ (util · หน่วยความจำ · ประวัติ 2 นาที) ทุก 2 วินาที | `agent.py` บนเครื่องที่เช่า |
| 3 ซ้ายล่าง | train loss · val loss · val macro-F1 ต่อ epoch | `train-log.csv` · `val-log.csv` |
| 4 ขวาล่าง | ตอบแล้ว ÷ ทั้งหมด · error · คำตอบต่อ upstream ของ `baseline_predictions.jsonl` · `predictions.jsonl` (+ M3 `val_predictions.jsonl`) | ไฟล์ผลบนเครื่องที่เช่า |
| มุมจอ | นาฬิกา UTC (วินาที) · nonce · sha สั้นของ `~/evidence` · `phase` | `agent.py` |

## เปิดใช้

```bash
# เครื่องที่เช่า (อ่านอย่างเดียว · ฟัง 127.0.0.1 เท่านั้น)
nohup python3 dashboard/agent.py --port 8765 > ~/dashboard-agent.log 2>&1 &

# เครื่องเรา
ssh -N -L 8765:127.0.0.1:8765 -p <ssh port> root@<host> &
python3 dashboard/serve.py --port 8770 &                       # http://127.0.0.1:8770/
pip install playwright && python3 -m playwright install chromium
python3 dashboard/capture.py --storage-state ~/secrets/vast-state.json --remote root@<host> --ssh-port <ssh port>

# เครื่องที่เช่า ก่อนเข้าช่วง teardown
bash dashboard/make_timelapse.sh            # → ~/evidence/evidence/live/timelapse/{train,eval}.mp4
```

- `capture.py` ตั้งชื่อภาพ `train_0001.jpg` … `eval_0001.jpg` (JPEG quality 70 · 1280 × 720) ตาม `phase` ใน `~/hw/PHASE` แล้ว `scp` ขึ้น `~/evidence/evidence/live/timelapse/frames/` ทันที และเตือนเมื่อภาพถึงช้ากว่า 60 วินาทีหรือใหญ่เกิน 150 KB
- storage state ของ Vast.ai ต้องอยู่นอก repository (`capture.py` ไม่ยอมใช้ไฟล์ใน repository) และไม่คัดลอกขึ้นเครื่องที่เช่า
- ถ้าตรวจแล้วยังมีจุดที่ไม่ถูกเบลอ `capture.py` จะไม่บันทึกภาพ Vast รอบนั้น และช่อง 1 ใช้ภาพก่อนหน้า
