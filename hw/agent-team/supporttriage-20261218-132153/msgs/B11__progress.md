# B11 progress
- 14:40 อ่าน spec (README การวัดคุณภาพ/Serving/รูปแบบไฟล์ผล/ขั้นที่ 4), PROBLEM.md, DESIGN 6.x, cluster.sh (B10), common.py/eval_val.py (B09), loadgen_receipt.py แล้ว
- พบ: cluster.sh ลง LoRA ชื่อ `trained` แต่ common.py/prompt.md ใช้ `triage` → สคริปต์ B11 เลือกชื่อจาก /v1/models ก่อนยิง (ห้ามเสียคำขอเดียวต่อรายการกับชื่อโมเดลผิด)
- ถัดไป: เขียน ai/eval/hidden_set.py + eval_hidden.py, ai/loadgen/{loadgen,summarize,failover}.py, dashboard/, selftest ด้วย mock vLLM + mini NGINX (stdlib)
- 14:55 เขียนเสร็จ + selftest ผ่าน: ai/eval/{hidden_set,eval_hidden}.py · ai/loadgen/{loadgen,summarize,failover,selftest}.py (mock vLLM + mini NGINX stdlib · ทดสอบ ORDER, ไม่ส่งซ้ำ, resume, error 4 แบบ, stream_broken, กติกาหยุด 2 ขั้น, run 2, N_f, failover window)
- ถัดไป: dashboard/ (agent.py บนเครื่องเช่า · serve.py + index.html บนเครื่องเรา · capture.py Playwright 20 s + เบลอ)
- 14:57 dashboard/ เสร็จ: agent.py (เครื่องเช่า) · serve.py + index.html (1280×720 4 ช่อง) · capture.py (Playwright ทุก 20 s · blur.js + ตรวจรั่วก่อนจับ · scp ขึ้น frames/) · make_timelapse.sh · ทดสอบด้วยข้อมูลปลอม + Playwright MCP: เฟรม 72 KB ไม่ล้นจอ · เบลอ email/ยอดเงิน/API key ได้ ราคา /hr ไม่เบลอ
- ยังไม่ได้รัน capture.py ด้วย Python Playwright จริง (เครื่องนี้ไม่มีแพ็กเกจ · ทดสอบ flow เดียวกันผ่าน MCP) · ปิด server ทดสอบทั้งหมดแล้ว
- เสร็จ B11
