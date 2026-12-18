# SupportTriage · ผลทดสอบ B12

**ผ่านเกณฑ์โหมดจำลองครบ** เมื่อ 18 ธันวาคม 2026 เวลา 15:03 น. (Asia/Bangkok) บน Linux ด้วย Docker Engine 29.9.1, Compose v5.6.0, Node.js 22.23.3 และ Chromium Headless Shell 161.0.8219.4

ทดสอบด้วย `AI_MODE=mock`, `BUG_MODE=0`, `MOCK_DELAY_MS=200` และ Dispatcher 8 ช่องใน process ของ Next.js ตาม `.env.example` ใช้โครงการ `supporttriage34` ตลอดการทดสอบ

## ผลที่วัดได้

| รายการ | ผล |
|---|---|
| Compose | สร้างและเปิด `db`, `mock-ai-0`, `mock-ai-1`, `nginx`, `web` ครบจาก volume ใหม่ และ build ซ้ำหลังแก้ SSE สำเร็จ |
| Health | `GET http://127.0.0.1:3430/api/health` ได้ HTTP 200 และ `{"status":"ok"}` ทั้งก่อนทดสอบและหลังเปิด replica กลับ |
| TypeScript และ Vitest 3.2.7 | `tsc --noEmit` ผ่าน · unit 119/119 · เมื่อเปิด integration ผ่านรวม 126/126 ใน 18.82 วินาที ไม่มีข้อที่ข้าม |
| Integration | ใช้ PostgreSQL แยกฐาน ทดสอบคิวด่วน 4 ต่อ 1, การลองซ้ำ, SSE, การกู้รายการหลัง restart และ rollback ก่อน commit ครบ 7 ข้อ |
| บัญชี | Chromium เข้าผ่านฟอร์มได้ทั้ง staff1, staff2, reviewer1, admin1 · รหัสผิดได้ 401 · staff2 ดูรายการและสตรีมของ U1 ไม่ได้ · admin1 ส่งหรือแก้ผลไม่ได้ · staff1 เปิด telemetry ไม่ได้ |
| R1 | REFUND ที่ 74 / 75 / 76% ได้ WARN / ALERT / ALERT |
| R2 | ORDER ที่ 59 / 60 / 61% ได้ WARN / OK / OK |
| R3 | คำตอบยาว 19 / 20 / 21 ตัวอักษร ได้ WARN / OK / OK |
| R4 | ข้อความยาว 4 / 5 / 6 ตัวอักษร ได้ INVALID / OK / OK และหมวด UNKNOWN ได้ INVALID |
| G5 และ G7 | `fail2` จบ OK ครั้งที่ 3 · `poison` จบ ERROR ครั้งที่ 3 ตามคาด · PAYMENT ที่มั่นใจ 90% แต่คำตอบสั้นได้ ALERT · REFUND ที่ข้อความสั้นได้ INVALID |
| SSE ถึงเบราว์เซอร์ | เมื่อส่ง `[[ORDER:90:120]] where is it` ตัวสังเกต DOM วัด `reply-draft` ในสถานะ PROCESSING ได้ 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120 ตัวอักษร · เพิ่ม 12 ครั้ง · `data-ttft-ms=208` · จบ OK |
| แก้ผลและรายงาน | เหตุผล 9 ตัวอักษรถูกปฏิเสธ 10 ตัวอักษรผ่าน เปลี่ยน OK เป็น WARN แล้วยังคงป้ายเดิม OK · CSV ตรงกับหน้าเว็บทั้ง 2 หน่วยงาน |
| ชุด 30 ข้อความ | OK 30/30 ใน **5.895 วินาที** นับก่อนส่งจนอ่านผลสุดท้ายครบ กำหนด 60 วินาที |
| NGINX | จับคู่ request ID ของชุดนี้กับ `logs/nginx_access.log` ครบ 30 รายการ HTTP 200 · `172.19.0.2:8001` และ `172.19.0.3:8002` ตัวละ 15 · หน้า telemetry มียอดสะสม 23 และ 25 ตามลำดับ |
| Failover | หยุด `mock-ai-1` รอ 10 วินาที ส่ง 20 ข้อความ ได้ **OK 20/20 ใน 4.987 วินาที** ทั้งหมดจบที่พอร์ต 8001 และใช้ Dispatcher ครั้งเดียวต่อรายการ ในจำนวนนี้ NGINX ลอง 8002 แล้วสลับไป 8001 ภายในคำขอเดิม 4 รายการ |

ตรวจลำดับเหตุการณ์ซ้ำด้วย unit test ที่จำลองสตรีมขาดหลังได้ token แรก ก่อนแก้พบว่า SSE ข้าม TTFT ของครั้งถัดไป หลังแก้ API และ Dispatcher ใช้ event bus และชนิดข้อมูลชุดเดียวกัน เมื่อเริ่มความพยายามใหม่ เซิร์ฟเวอร์และหน้าเว็บล้างค่า TTFT พร้อมคำตอบร่าง การทดสอบยืนยันว่าได้รับค่าใหม่และถอดผู้ฟังเมื่อจบ

## วิธีรันซ้ำจาก app/

ใช้ Node.js 22, npm, Docker Compose, Bash, curl และไลบรารีระบบที่ Chromium ต้องการ ฝั่ง host ต้องเข้าถึง Docker bridge ได้สำหรับ `scripts/integration.sh` เท่านั้น

ใน repository ที่มี `../../.git` ใช้ค่าเริ่มต้นได้เลย โฟลเดอร์แผนที่ใช้ทดสอบไม่มี Git metadata จึงรันสองบรรทัดนี้ก่อน เพื่อป้องกัน Docker สร้างไดเรกทอรีนอก app/ ค่า commit บนหน้าเว็บจึงเป็น `nogit` รอบนี้

```bash
mkdir -p logs/no-git
export GIT_METADATA_DIR=./logs/no-git
```

```bash
cp .env.example .env && docker compose -p supporttriage34 up -d --build
curl -fsS --retry 60 --retry-delay 1 --retry-all-errors -w ' HTTP %{http_code}\n' http://127.0.0.1:3430/api/health
docker compose -p supporttriage34 exec -T nginx nginx -t
(
  cd web
  npm ci --no-audit --no-fund
  npm run typecheck
  npm test
  PLAYWRIGHT_BROWSERS_PATH=0 npx playwright install chromium --only-shell
)
scripts/integration.sh
scripts/smoke.sh
docker compose -p supporttriage34 down
docker compose -p supporttriage34 ps -a
```

`npm test` ข้าม 7 ข้อที่ต้องใช้ฐานข้อมูลโดยตั้งใจ ส่วน `scripts/integration.sh` สร้างฐานทดสอบชั่วคราว เปิดชุดทดสอบทั้งหมด และลบเฉพาะฐานนั้นเมื่อจบ ห้ามตั้ง `B06_INTEGRATION=1` กับฐานใช้งานจริง เพราะชุดทดสอบนี้ล้างตาราง

`scripts/smoke.sh` เรียก `web/tests/smoke.mjs` และตรวจเฉพาะรหัสรายการที่เพิ่งส่ง เก็บผลไว้ในฐาน mock โดยไม่เรียก reset สคริปต์เปิด replica กลับและรีสตาร์ต NGINX หลังทดสอบ failover คำสั่ง `down` รอบนี้คืนค่า 0 และ `ps -a` ไม่เหลือ container ของโครงการ เก็บ volume `supporttriage34_pgdata` ไว้

## การตรวจเสริม

- ทดสอบ mock-ai ใน container ด้วย `(cat mock-ai/test_server.py; printf '\nunittest.main()\n') | docker compose -p supporttriage34 exec -T mock-ai-0 python -` ผ่าน 3/3
- `python3 ai/train/selftest.py` ผ่านส่วนแบ่งข้อมูลและประเมิน validation จำลอง ข้ามการฝึกจำลองที่ต้องใช้ PyTorch เพราะ Python ที่ใช้ไม่มีแพ็กเกจนี้ ส่วน `python3 ai/loadgen/selftest.py --only eval` ผ่าน
- ฝั่ง GPU ใช้ชื่อ LoRA `trained` ให้ตรงกับ `ai/serve/cluster.sh` และตั้ง `AI_MODEL=trained` เมื่อใช้ GPU ฝั่ง mock ยังใช้ `triage` ตรวจชื่อและการเลือกโมเดลด้วยข้อมูลจำลองเท่านั้น รอบ B12 ไม่ได้เทรนหรือวัดสมรรถนะบน GPU จริง
