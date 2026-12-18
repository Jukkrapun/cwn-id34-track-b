"""ค่าและฟังก์ชันที่ prepare_data.py · train.py · eval_val.py ใช้ร่วมกัน (ไม่พึ่งไลบรารีนอก stdlib)

- TAG · NONCE · SEED ของข้อนี้ (SEED คำนวณจาก nonce ตามสูตรของโจทย์กลาง แล้วตรวจกับค่าที่คาดไว้)
- 11 หมวด · 27 เจตนา · system prompt (อ่านจาก ai/prompt.md)
- การแปลงคำตอบของโมเดลเป็น answer (DESIGN 6.4) และตัวชี้วัด (โจทย์หัวข้อ 6)
"""
import hashlib
import json
import math
import os
import re
import time
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

TAG = "hw-34b-cy2t4i"
NONCE = "cy2t4i7na6m0"
SEED = int(hashlib.sha256(NONCE.encode()).hexdigest()[:8], 16)
assert SEED == 200011650, SEED

BASE_MODEL = "Qwen/Qwen3-4B-Instruct-2507"
ADAPTER_NAME = "trained"  # ชื่อ LoRA ใน vLLM (--lora-modules trained=<adapter>) = AI_MODEL ของโมเดลที่เทรน

DATASET_ID = "bitext/Bitext-customer-support-llm-chatbot-training-dataset"
DATASET_REVISION = "430d1a89bd93bd1fa23c16f29dd53e73f0087443"  # commit ของ repo Dataset (2024-07-18)
DATASET_LICENSE = "CDLA-Sharing-1.0"
N_ROWS = 26872
N_TRAIN, N_VAL = 8000, 800
REPLY_MAX_CHARS = 300
MAX_TOKENS = 256

CATEGORIES = {
    "ACCOUNT": ["create_account", "delete_account", "edit_account", "recover_password",
                "registration_problems", "switch_account"],
    "ORDER": ["cancel_order", "change_order", "place_order", "track_order"],
    "REFUND": ["check_refund_policy", "get_refund", "track_refund"],
    "CONTACT": ["contact_customer_service", "contact_human_agent"],
    "INVOICE": ["check_invoice", "get_invoice"],
    "PAYMENT": ["check_payment_methods", "payment_issue"],
    "FEEDBACK": ["complaint", "review"],
    "DELIVERY": ["delivery_options", "delivery_period"],
    "SHIPPING": ["change_shipping_address", "set_up_shipping_address"],
    "SUBSCRIPTION": ["newsletter_subscription"],
    "CANCEL": ["check_cancellation_fee"],
}
INTENT_TO_CATEGORY = {i: c for c, ints in CATEGORIES.items() for i in ints}
assert len(CATEGORIES) == 11 and len(INTENT_TO_CATEGORY) == 27

APP_DIR = Path(__file__).resolve().parents[2]      # hw/app
PROMPT_MD = APP_DIR / "ai" / "prompt.md"
HW_DIR = Path(os.environ.get("HW_DIR", str(Path.home() / "hw")))
RESULTS_TRAIN = HW_DIR / "results" / "train"
DATA_DIR = HW_DIR / "data"
DRYRUN_DIR = HW_DIR / "dryrun"


# ---------------------------------------------------------------- prompt
def load_system_prompt(path=PROMPT_MD):
    """code block แรกใต้หัวข้อ '## System prompt' ของ ai/prompt.md (ไม่มี \\n ท้าย)"""
    md = Path(path).read_text(encoding="utf-8")
    sec = md.split("## System prompt", 1)[1]
    m = re.search(r"```text\n(.*?)\n```", sec, re.S)
    if not m:
        raise SystemExit(f"ไม่พบ system prompt ใน {path}")
    prompt = m.group(1)
    for c, ints in CATEGORIES.items():  # prompt ต้องมีครบ 11 หมวด 27 เจตนา
        if f"{c}: {', '.join(ints)}" not in prompt:
            raise SystemExit(f"system prompt ไม่มีบรรทัดของหมวด {c}")
    return prompt


def sha256_text(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def make_reply(response):
    return response.strip()[:REPLY_MAX_CHARS].rstrip()


def target_json(category, intent, reply):
    """คำตอบเป้าหมายตอนเทรน: ช่องเรียง category → intent → reply"""
    return json.dumps({"category": category, "intent": intent, "reply": reply}, ensure_ascii=False)


def build_messages(system_prompt, text):
    return [{"role": "system", "content": system_prompt}, {"role": "user", "content": text}]


# ---------------------------------------------------------------- ข้อมูลที่แบ่งแล้ว
def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def check_row_index(i):
    """ด่านสุดท้ายก่อนใช้แถวใด ๆ: แถว i mod 10 = 9 ห้ามใช้ทุกขั้น"""
    if int(i) % 10 == 9:
        raise SystemExit(f"แถว {i} เป็นแถวที่ห้ามใช้ (i mod 10 = 9)")


# ---------------------------------------------------------------- เวลาและไฟล์
def utc_now_iso(t=None):
    t = time.time() if t is None else t
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t)) + f".{int((t % 1) * 1000):03d}Z"


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def write_json(path, obj):
    tmp = Path(str(path) + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


# ---------------------------------------------------------------- คำตอบของโมเดล → answer (DESIGN 6.4)
CATEGORY_VALUE_RE = re.compile(r'"category"\s*:\s*"([^"]*)"')


def parse_model_json(text):
    """ตัดจาก { ตัวแรกถึง } ตัวสุดท้าย → dict ที่มี category · intent · reply เป็น string หรือ None"""
    a, b = text.find("{"), text.rfind("}")
    if a < 0 or b <= a:
        return None
    try:
        obj = json.loads(text[a:b + 1])
    except ValueError:
        return None
    if not isinstance(obj, dict) or not all(isinstance(obj.get(k), str) for k in ("category", "intent", "reply")):
        return None
    return obj


def category_span(text):
    m = CATEGORY_VALUE_RE.search(text)
    return (m.start(1), m.end(1)) if m else None


def category_logprobs(text, tokens):
    """tokens = [(char_start, char_end, token, logprob)] ตามลำดับ → token ที่ซ้อนกับช่วงค่า category"""
    span = category_span(text)
    if span is None:
        return []
    s, e = span
    return [{"token": tok, "logprob": lp} for a, b, tok, lp in tokens if a < e and b > s]


def conf_pct_from_logprobs(logprobs):
    if not logprobs:
        return 0
    conf = math.exp(sum(float(x["logprob"]) for x in logprobs))
    return max(0, min(100, math.floor(conf * 100)))


def answer_from_raw(raw):
    """raw = {"text", "logprobs" (เฉพาะ token ของค่า category), "completion_tokens"} → answer หรือ None"""
    obj = parse_model_json(raw.get("text") or "")
    if obj is None:
        return None
    return {"category": obj["category"].strip().upper(),
            "intent": obj["intent"].strip().lower(),
            "conf_pct": conf_pct_from_logprobs(raw.get("logprobs") or []),
            "reply_len": len(obj["reply"].strip())}


def truth_answer(row):
    return {"category": row["category"], "intent": row["intent"], "conf_pct": 100,
            "reply_len": len(row["reply"].strip())}


# ---------------------------------------------------------------- ตัวชี้วัด (โจทย์หัวข้อ 6)
def round_half_up(x, nd):
    return float(Decimal(repr(x)).quantize(Decimal(1).scaleb(-nd), rounding=ROUND_HALF_UP))


def compute_metrics(pairs):
    """pairs = [(truth_category, truth_intent, answer หรือ None)]

    บรรทัดที่ answer เป็น null หรือ category ไม่อยู่ใน 11 หมวด = คำตอบผิด (FN ของหมวดในเฉลย ไม่เป็น FP ของหมวดใด)
    macro_f1_category = ค่าเฉลี่ย F1 ของหมวดที่มีในเฉลย (เฉลี่ยค่าที่ยังไม่ปัด แล้วปัดครั้งเดียว)
    """
    M = len(pairs)
    truth_cats = sorted({t for t, _, _ in pairs})
    tp = {c: 0 for c in CATEGORIES}
    fp = {c: 0 for c in CATEGORIES}
    fn = {c: 0 for c in CATEGORIES}
    intent_ok = valid = 0
    for t_cat, t_int, ans in pairs:
        if ans is not None:
            valid += 1
        pred = ans["category"] if ans is not None and ans["category"] in CATEGORIES else None
        if pred == t_cat:
            tp[t_cat] += 1
        else:
            fn[t_cat] += 1
            if pred is not None:
                fp[pred] += 1
        if pred is not None and ans["intent"] == t_int:
            intent_ok += 1
    f1 = {c: (2 * tp[c] / (2 * tp[c] + fp[c] + fn[c]) if (2 * tp[c] + fp[c] + fn[c]) else 0.0)
          for c in truth_cats}
    macro = sum(f1.values()) / len(f1) if f1 else 0.0
    return {
        "M": M,
        "macro_f1_category": round_half_up(macro, 3),
        "acc_intent": round_half_up(100 * intent_ok / M, 1) if M else 0.0,
        "json_valid_pct": round_half_up(100 * valid / M, 1) if M else 0.0,
        "per_category": {c: {"tp": tp[c], "fp": fp[c], "fn": fn[c], "f1": round(f1[c], 4)} for c in truth_cats},
        "macro_f1_unrounded": macro,
    }
