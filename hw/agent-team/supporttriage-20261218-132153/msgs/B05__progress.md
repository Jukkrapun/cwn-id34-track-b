อ่าน board, Compose, DESIGN และตาราง intent แล้ว เขียน NGINX 30s ตาม B05 และชุดทดสอบ mock กำลังเตรียม Docker ทดสอบสตรีมและ failover
สร้าง mock-ai/server.py และ Dockerfile แล้ว ทดสอบ unittest ผ่านทั้ง 3 กรณี รวม confidence 0–100 กำลังทดสอบผ่าน NGINX และหยุด replica ในโปรเจกต์ Compose แยก
เสร็จแล้ว ตรวจ nginx -t, log_format, auth, SSE, 11 intents, conf 0–100, กระจาย 30/30 และ failover 20/20 ผ่าน เก็บกวาดชุดทดสอบ Docker แล้ว
