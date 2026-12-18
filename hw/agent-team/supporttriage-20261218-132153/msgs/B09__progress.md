# B09 progress
- 13:40 เขียน ai/prompt.md · ai/train/common.py · prepare_data.py · train.py · eval_val.py แล้ว · py_compile ผ่าน
- ตรวจแล้ว: สูตร split (21,498/2,687 → 8,000/800 ไม่มี i mod 10 = 9) · ตัวอย่างคำนวณ macro_f1 ของโจทย์ = 0.656 · prepare_data --dry-run --synthetic · eval_val --dry-run กับ mock (error 3 แบบ · answer คำนวณซ้ำจาก raw ตรง)
- กำลังทำ: ซ้อม train.py บน CPU ด้วยโมเดลจิ๋ว (venv ชั่วคราวใน ai/train/.dryrun ลบทิ้งหลังจบ)
- 14:24 รอบ resume: อ่านไฟล์เดิมแล้ว · ยืนยัน revision 430d1a89… + license cdla-sharing-1.0 จาก HF API · prompt ตรงกับ web/dispatcher SYSTEM_PROMPT · กำลังทำ selftest แบบไม่เปิด server ค้าง + dry-run train บน CPU (timeout 120)
- 14:33 เสร็จ: แก้ train.py (eval epoch 0 เป็น opt-in · กัน n_tok=0 · นับงบเวลาจาก ~/hw/PHASE) · เพิ่ม ai/train/selftest.py (mock เป็น thread ใน process) PASS ทุกข้อ ยกเว้น curves.png (ไม่มี matplotlib) · pip install transformers/peft/matplotlib เกิน 120 วิ → ข้าม · ลบ .dryrun แล้ว
