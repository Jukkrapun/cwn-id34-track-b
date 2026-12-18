# PROMPTS · hw-34b-cy2t4i

พรอมต์ทุกขั้นที่ใช้จริง เรียงตามรหัสขั้น (A1 … E3) · คำตอบของ AI แต่ละขั้นอยู่ใน [`results/answers/`](results/answers/)

## ระยะ A · A1–A4 (18 ธ.ค. 2569)

- เครื่องมือ: Claude Code (desktop) · โมเดล Claude Opus 5.5
- วิธีทำ: session หลักแตกงานเป็น 2 sub-agent (fork) ทำขนานกัน ข้อละ 1 ตัว · ตัวนี้คือของแทร็ก B
- คำตอบ: [`results/answers/A1-A4.md`](results/answers/A1-A4.md) · ไฟล์ผลอยู่ใน [`docs/`](docs/)

### พรอมต์ของผู้ใช้

```text
เริ่มระยะ A
```

### พรอมต์ที่ session หลักส่งให้ sub-agent ของแทร็ก B

```text
You are the fork writing PHASE A docs for TRACK B only (problem 5 SupportTriage, tag hw-34b-cy2t4i, SEED 200011650). Write files ONLY under D:\Project\track-4-ai-vibe-codeing\final-homework\cwn-id34-track-b\hw\docs\ — do NOT commit, push, or touch track A. Re-read D:\Project\track-4-ai-vibe-codeing\Teaching_CWN2026\05_Final_Homework\problems\05_supporttriage.md and the relevant parts of ..\README.md (กติกากลาง incl. conf = exp(sum logprob) and conf_pct=floor(conf×100), ข้อกำหนดของเว็บเพื่อการตรวจ, ระยะ A, เกณฑ์คะแนน A, t0_kit/README.md changes) before writing. Language: Thai (keep identifiers/values in English). Delete hw/docs/.gitkeep when done.

Files and grading targets (must fully satisfy rows A1, A2a, A2b, A2c, A3a, A3b, A3c, A4):
1. USER-STORIES.md — ≥18 stories, IDs US-01…; each: role (ONLY เจ้าหน้าที่ทีมอีเมล/ทีมแชต = ผู้ส่งงาน, หัวหน้ากะ = ผู้ตรวจทาน, เจ้าหน้าที่ไอที = ผู้ดูแลระบบ), "ในฐานะ… ฉันต้องการ… เพื่อ…", priority Must/Should/Could, a verbatim quote from interview §1.1 with speaker name, acceptance criteria (Given/When/Then, exact numbers). Include streaming draft (SSE), out-of-scope items as Won't notes only (not counted).
2. REQUIREMENTS.md — FR-xx list (incl. SSE reply-draft with data-ttft-ms); BR section with exactly G1–G12 and R1–R4 (16 rules), each with rule text and for every numeric rule a 3-point boundary table matching spec exactly (G1 0/30/31 (+29); G2 text 499/500/501 chars + empty line, counted as code points after trim, mock prefix excluded; G3 4/5/6; G4 consecutive urgent 3/4 + no-normal case; G5 fail 2 then OK/fail 3; G6 P+n 199/200/201 with Retry-After 60; G8 9/10/11; G9 rounding half-up + NA; G10 59.9/60.0/60.1; R1 conf 74/75/76 for REFUND plus CANCEL/PAYMENT at 75; R2 59/60/61; R3 reply_len 19/20/21; R4 L 4/5/6 and category outside the 11); NFR ≥7 with numbers identical to the problem (p95 TTFT ≤2000 ms, p5 speed ≥15.0 tok/s, error <1%, macro_f1_category ≥0.850, trained−baseline ≥0.050, max_tokens 256, 30-item batch final within 60 s, /api/health within 600 s, customer text never sent outside the rented machine, API key never in code/browser, failover [40,90) errors = 0, train ≤60 min); traceability table US → FR/BR/NFR with every Must story mapped.
3. DESIGN.md — 4 Mermaid diagrams that render on GitHub (flowchart Architecture, erDiagram ER, sequenceDiagram incl. SSE web→browser, stateDiagram-v2 for item status incl. retries & override). Quote node labels containing Thai, spaces, parentheses or slashes. Then: API contract Dispatcher↔NGINX = OpenAI-compatible vLLM POST /v1/chat/completions with Authorization: Bearer <AI_API_KEY>, body {model, messages[system prompt listing 11 categories + 27 intents, user text], stream:true, temperature:0, max_tokens:256, logprobs:true, top_logprobs:1, stream_options:{include_usage:true}}, SSE chunks, X-Upstream/X-Request-Id, 60 s timeout to last chunk, error definitions; how the web extracts category tokens' logprobs to compute conf_pct and reply_len; NGINX least_conn, proxy_buffering off, proxy_next_upstream error timeout non_idempotent, client_max_body_size 32m, upstreams 127.0.0.1:8001 (GPU0) and :8002 (GPU1), log_format hw with tag hw-34b-cy2t4i. Outbox/Dispatcher design covering G3, G4 (selection algorithm with consecutive-urgent counter persisted in DB, FOR UPDATE SKIP LOCKED, global data-seq on first pick), G5 (attempts ≤3, retry on non-200/timeout/stream broken/unparseable JSON→ per problem: unparseable JSON = answer null and ERROR per G5 — state precisely how you treat it), G6 (P count under lock; Retry-After = max(60, ceil((P+n−200)/8)×60)). Decisions: Next.js (TypeScript) on port 3430 with the Dispatcher inside the web container (compose services exactly web, db, nginx, mock-ai-0, mock-ai-1), PostgreSQL, rule engine in web shared by both modes, SSE relay from Dispatcher through DB/in-process pub-sub to browser. Mock design: prefix [[CATEGORY:conf:reply_len]] (default ORDER/90/120), intent = first intent of category, streams 'x'×reply_len in 10-char chunks every 100 ms, emits logprobs for the category token such that floor(exp(sum)×100) == conf exactly (e.g. logprob = ln((conf+0.5)/100), handle conf 100 and 0), `poison`→500 always, `fail2`→500 twice then OK, MOCK_DELAY_MS. Then a section "ข้อกำหนดของเว็บเพื่อการตรวจ" reproducing all 5 parts of the main README (startup 3 commands + .env.example with STUDENT_TAG=hw-34b-cy2t4i; test accounts; mock & test API; pages with every data-testid and data-* attribute, using submit-text; V1–V17 table) adapted to SupportTriage, plus the item detail page with reply-draft and data-ttft-ms. Include /telemetry upstream-row state rules and build-stamp.
4. TEST-DATA.md — concrete inputs for every boundary point of R1–R4 and TC-PRI-1/2, TC-R4-4, TC-SSE-1, plus G1–G6, G8–G10 boundary data (e.g., how to build a 500-char line and 501-char line, Thai/emoji code-point note).
5. BUGS-SECRET.md — BUG_MODE=1 introduces exactly 3 boundary bugs: R1 (money category conf 75 → WARN, i.e. uses >75), R4 (L=5 → INVALID, i.e. uses <6), G6 (P+n=200 rejected, i.e. uses <200). For each: rule, correct vs buggy condition, exposing input, expected vs buggy result, which TC should catch it. Mark "ห้ามเปิดก่อนขั้น D5".

Be precise; no placeholder text. When done, report the file list with line counts and any spec ambiguities you resolved.
```

## ระยะ B · B1–B3 (18 ธ.ค. 2569)

### พรอมต์ของผู้ใช้
- "เริ่มระยะ B"
- "ผม switch user yolo2 เป็นคนละบัญชีเสร็จแล้วครับ"
- "เริ่มรันแทร็ก B เลยครับ"

### คำสั่งที่ session หลักรัน
- ปรับ `blocks.json` ตามบทเรียนแทร็ก A:
  - timeout ต่อบล็อก 900–2,400 วินาที
  - review `max_rounds` 3
  - B12 ใช้ compose project `supporttriage34`
- `dagplan.py dag` → `plan` (ใช้ k จากแทร็ก A ได้ `PLAN-run.md`) → `export`
- แก้ `graph.json` ให้แต่ละบล็อกเขียนได้ทั้งโฟลเดอร์ แทนข้อจำกัดไฟล์เดียว → `run supporttriage --detach`
- รอบแรก run_id `supporttriage-20261218-132153` (`hw/plan/run.log`) ได้ 8/12:
  - B09 timeout เพราะ dry-run ค้าง
  - B06 ผู้ตรวจขอแก้ 2 ข้อแต่ไม่มีบัญชี Claude ว่าง
  - B11/B12 ถูกบล็อก
- resume 14:22 หลังโควตา session ของ yolo2 รีเซ็ต: `team.py run graph-fix.json --resume supporttriage-20261218-132153 --recheck` (`hw/plan/run-resume.log`)
  - B09: ให้ใช้ไฟล์เดิม · ทุกคำสั่ง `timeout 120` · ห้ามเปิด server ค้าง
  - B06: ใส่ข้อเสนอ 2 ข้อของผู้ตรวจ
  - B11: ปิด mock server ก่อนตอบ
- `dagplan.py report supporttriage` → `hw/plan/REPORT.md`, `gantt-actual.png`, `compare.png`, `calib.json`

### คำตอบ
- คำตอบของแต่ละบล็อกอยู่ที่ `hw/agent-team/supporttriage-20261218-132153/out/*.md`
- กระดานกลางอยู่ที่ `board.md` และ ledger อยู่ที่ `ledger.jsonl`
