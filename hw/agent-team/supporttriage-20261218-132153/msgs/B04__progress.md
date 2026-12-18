## 2026-12-18 13:30 · B04 เสร็จ
- web/lib/rules.ts: R1–R4+G7 (decide), splitLines/validateBatch (G1–G3, code point, ส่วนนำ mock), checkCapacity/retryAfterSeconds (G6), validateOverride (G8), okRateTenths/okRate/alertColor (G9/G10), bangkokDate, reportRows/reportCsv (G11), bugMode() อ่าน process.env.BUG_MODE === '1' (บั๊ก 1, 2, 3 ทั้งหมดอยู่ใน rules.ts)
- web/lib/parse.ts: StreamAccumulator (push payload ของ data:), parseAnswer(text, tokens, completion_tokens), conf_pct ตาม DESIGN 6.4
- web/tests/rules.test.ts: 103 tests ผ่าน (npx vitest run tests/) · tsc --noEmit ผ่าน
