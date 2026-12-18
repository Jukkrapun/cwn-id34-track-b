"""ชุดวัดผลลับและค่าที่ eval_hidden.py · loadgen.py · failover.py ใช้ร่วมกัน (stdlib เท่านั้น)

- อ่าน hidden_eval/manifest.csv (id, sha256) และ <id>.txt · ตรวจ sha256 ของทุกไฟล์ก่อนใช้
- ORDER = sorted(IDS, key=sha256(f"{NONCE}:{id}")) ตามโจทย์กลาง (IDS = คอลัมน์ id ของ manifest.csv)
- API key จาก AI_API_KEY หรือไฟล์ (ไม่พิมพ์ ไม่บันทึก)
- ถามรายชื่อโมเดลผ่าน NGINX ก่อนยิง เพราะ 1 รายการส่งได้ 1 ครั้ง ห้ามเสียคำขอกับชื่อโมเดลที่ไม่มี
- เวลา UTC ISO 8601 ละเอียดถึงมิลลิวินาที (แปลงไปกลับเป็นมิลลิวินาทีจำนวนเต็ม)
"""
import calendar
import csv
import hashlib
import http.client
import json
import os
import sys
import time
import urllib.parse
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[2]  # hw/app
sys.path.insert(0, str(APP_DIR / "ai" / "train"))
import common as C  # noqa: E402  (TAG · NONCE · system prompt · การแปลงคำตอบ)

TAG = C.TAG
NONCE = C.NONCE
BASE_MODEL = C.BASE_MODEL
MAX_TOKENS = C.MAX_TOKENS
# ชื่อปัจจุบันจาก cluster.sh และชื่อเดิมของ adapter สำหรับเครื่องที่เปิดอยู่
TRAINED_CANDIDATES = (C.ADAPTER_NAME, "triage")
DEFAULT_BASE_URL = "http://127.0.0.1:8080"
HIDDEN_DIR = C.HW_DIR / "hidden_eval"
DEFAULT_KEY_FILE = C.HW_DIR / ".ai_api_key"


# ---------------------------------------------------------------- เวลา
def iso(t):
    """epoch วินาที → 2026-12-20T08:15:30.123Z (ตัดเศษ ไม่ปัด)"""
    ms = int(t * 1000)
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(ms // 1000)) + f".{ms % 1000:03d}Z"


def iso_ms(s):
    """2026-12-20T08:15:30.123Z → มิลลิวินาทีตั้งแต่ epoch (จำนวนเต็ม) · None → None"""
    if s is None:
        return None
    head, _, frac = s.rstrip("Z").partition(".")
    sec = calendar.timegm(time.strptime(head, "%Y-%m-%dT%H:%M:%S"))
    return sec * 1000 + int((frac + "000")[:3])


# ---------------------------------------------------------------- ชุดวัดผลลับ
def order_ids(ids, nonce=NONCE):
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def load_hidden(hidden_dir=HIDDEN_DIR, verify=True):
    """คืน (order, texts, manifest_path) · texts[id] = ข้อความหลังตัดช่องว่างหัวท้าย"""
    d = Path(hidden_dir).expanduser()
    manifest = d / "manifest.csv"
    if not manifest.exists():
        raise SystemExit(f"ไม่พบ {manifest} · แตก hidden_eval_p05_supporttriage.zip แล้วชี้ --hidden-dir")
    with open(manifest, newline="", encoding="utf-8-sig") as f:
        rows = [{k.strip(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]
    ids = [r["id"] for r in rows]
    if not ids or len(set(ids)) != len(ids):
        raise SystemExit(f"{manifest}: id ว่างหรือซ้ำ ({len(ids)} แถว · ไม่ซ้ำ {len(set(ids))})")
    texts, bad = {}, []
    for r in rows:
        p = d / f"{r['id']}.txt"
        if not p.exists():
            bad.append(f"{r['id']}: ไม่มีไฟล์")
            continue
        b = p.read_bytes()
        text = b.decode("utf-8-sig").strip()
        if verify and r.get("sha256"):
            want = r["sha256"].lower()
            # manifest อาจเป็น sha256 ของไฟล์ หรือของข้อความหลังตัดช่องว่าง (แบบ split.json) · ตรงอย่างใดอย่างหนึ่งพอ
            if want not in (hashlib.sha256(b).hexdigest(), C.sha256_text(text)):
                bad.append(f"{r['id']}: sha256 ไม่ตรง")
        if not text:
            bad.append(f"{r['id']}: ข้อความว่าง")
        texts[r["id"]] = text
    if bad:
        raise SystemExit("ชุดวัดผลลับไม่ครบหรือไม่ตรง manifest:\n  " + "\n  ".join(bad[:20]))
    return order_ids(ids), texts, manifest


# ---------------------------------------------------------------- API key และโมเดล
def api_key(key_file=None):
    key = os.environ.get("AI_API_KEY", "").strip()
    if not key:
        p = Path(key_file).expanduser() if key_file else DEFAULT_KEY_FILE
        if p.exists():
            key = p.read_text(encoding="utf-8").strip()
    if not key:
        raise SystemExit("ไม่พบ API key: export AI_API_KEY=... หรือ --key-file <ไฟล์บรรทัดเดียว>")
    return key


def check_base_url(base_url, allow_direct=False):
    """ทุกคำขอต้องผ่าน NGINX :8080 · ห้ามชี้ upstream 8001/8002 ตรง"""
    port = urllib.parse.urlsplit(base_url).port
    if port in (8001, 8002) and not allow_direct:
        raise SystemExit(f"{base_url} เป็น upstream ตรง · ต้องยิงผ่าน NGINX http://127.0.0.1:8080")


def served_models(base_url, key, timeout=10):
    u = urllib.parse.urlsplit(base_url)
    conn = http.client.HTTPConnection(u.hostname, u.port or 80, timeout=timeout)
    try:
        conn.request("GET", u.path.rstrip("/") + "/v1/models", headers={"Authorization": f"Bearer {key}"})
        r = conn.getresponse()
        body = r.read()
        if r.status != 200:
            raise SystemExit(f"GET /v1/models ผ่าน NGINX ได้ HTTP {r.status} (key ถูกไหม · NGINX เปิดอยู่ไหม)")
        return [m["id"] for m in json.loads(body)["data"]], r.getheader("X-Upstream")
    except OSError as e:
        raise SystemExit(f"เชื่อมต่อ {base_url} ไม่ได้: {e}")
    finally:
        conn.close()


def resolve_model(want, served):
    """want = baseline · trained · หรือชื่อโมเดลตรง ๆ → ชื่อที่ server มีจริง (ไม่มี = หยุดก่อนยิง)"""
    if want == "baseline":
        cands = (BASE_MODEL,)
    elif want == "trained":
        cands = TRAINED_CANDIDATES
    else:
        cands = (want,)
    for c in cands:
        if c in served:
            return c
    raise SystemExit(f"server ไม่มีโมเดล {' / '.join(cands)} (มี {served}) · ยังไม่ส่งคำขอใด")


def chat_body(model, system_prompt, text, logprobs):
    """คำขอเดียวกับ Dispatcher (DESIGN 6.1) · loadgen ไม่ขอ logprobs ตามตารางการวัด Serving"""
    body = {"model": model, "messages": C.build_messages(system_prompt, text), "stream": True,
            "temperature": 0, "max_tokens": MAX_TOKENS, "stream_options": {"include_usage": True}}
    if logprobs:
        body["logprobs"] = True
        body["top_logprobs"] = 1
    return body
