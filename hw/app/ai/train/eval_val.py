#!/usr/bin/env python3
"""M3 · วัด Baseline และโมเดลที่เทรนบน validation 800 แถว ผ่าน NGINX (ช่วง phase = eval)

- ส่งทุกแถวไปที่ http://127.0.0.1:8080/v1/chat/completions (NGINX ของระบบแบบที่ 3 · ห้ามเรียก upstream ตรง)
  1 คำขอต่อ 1 แถว · ส่งพร้อมกัน 4 คำขอ · ไม่ส่งซ้ำ · timeout 60 วินาที (ถึง [DONE])
- คำขอเหมือน Dispatcher ทุกช่อง (DESIGN 6.1): system prompt จาก ai/prompt.md · stream · temperature 0 · max_tokens 256
  · logprobs + top_logprobs 1 · stream_options.include_usage
  Baseline: model = Qwen/Qwen3-4B-Instruct-2507 (ไม่ใส่ adapter) · โมเดลที่เทรน: model = trained (LoRA)
- 1 บรรทัดต่อ 1 คำขอใน val_predictions.jsonl (schema predictions.jsonl ของโจทย์กลาง + truth) เขียนทันทีที่ได้คำตอบ
  request_id · x_upstream อ่านจาก header X-Request-Id · X-Upstream ที่ NGINX แนบมา
- answer แปลงจาก raw ตาม DESIGN 6.4 · ตัวชี้วัดตามโจทย์หัวข้อ 6 → val_metrics.json

ใช้
  AI_API_KEY=... python3 eval_val.py                      # ทั้ง baseline และ trained
  python3 eval_val.py --key-file ~/hw/.ai_api_key --models trained --resume
  python3 eval_val.py --metrics-only                       # คำนวณตัวชี้วัดซ้ำจากไฟล์ (ไม่เรียก server)
  python3 eval_val.py --dry-run                            # 32 แถวต่อโมเดล เขียนลง ~/hw/dryrun/train/
"""
import argparse
import http.client
import json
import math
import os
import socket
import sys
import threading
import time
import urllib.parse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common as C  # noqa: E402

MODEL_NAMES = {"baseline": C.BASE_MODEL, "trained": C.ADAPTER_NAME}


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", default="http://127.0.0.1:8080", help="NGINX (ห้ามชี้ upstream 8001/8002 ตรง)")
    ap.add_argument("--key-file", default=None, help="ไฟล์ที่มี API key บรรทัดเดียว (ถ้าไม่ตั้ง AI_API_KEY)")
    ap.add_argument("--models", default="baseline,trained")
    ap.add_argument("--baseline-model", default=MODEL_NAMES["baseline"])
    ap.add_argument("--trained-model", default=MODEL_NAMES["trained"])
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--timeout", type=float, default=60.0)
    ap.add_argument("--data_dir", default=None, help="ที่อยู่ val.jsonl (ค่าเริ่มต้น ~/hw/data)")
    ap.add_argument("--out_dir", default=None, help="ค่าเริ่มต้น ~/hw/results/train (dry-run: ~/hw/dryrun/train)")
    ap.add_argument("--resume", action="store_true", help="ข้าม (model, id) ที่มีในไฟล์แล้ว")
    ap.add_argument("--overwrite", action="store_true", help="เขียนทับไฟล์เดิม")
    ap.add_argument("--metrics-only", action="store_true")
    ap.add_argument("--no-check-models", action="store_true", help="ไม่เรียก GET /v1/models ก่อนเริ่ม")
    ap.add_argument("--dry-run", action="store_true", help="32 แถวต่อโมเดล")
    a = ap.parse_args()
    root = C.DRYRUN_DIR if a.dry_run else None
    a.data_dir = Path(a.data_dir or (root / "data" if root and (root / "data" / "val.jsonl").exists() else C.DATA_DIR)).expanduser()
    a.out_dir = Path(a.out_dir or (root / "train" if root else C.RESULTS_TRAIN)).expanduser()
    a.models = [m.strip() for m in a.models.split(",") if m.strip()]
    bad = [m for m in a.models if m not in MODEL_NAMES]
    if bad:
        ap.error(f"--models รับเฉพาะ baseline,trained (ได้ {bad})")
    a.model_names = {"baseline": a.baseline_model, "trained": a.trained_model}
    return a


def api_key(a):
    key = os.environ.get("AI_API_KEY", "").strip()
    if not key and a.key_file:
        key = Path(a.key_file).expanduser().read_text(encoding="utf-8").strip()
    if not key:
        raise SystemExit("ไม่พบ API key: ตั้ง AI_API_KEY หรือ --key-file")
    return key


def load_val(a):
    rows = C.read_jsonl(a.data_dir / "val.jsonl")
    for r in rows:
        C.check_row_index(r["row"])
    split_path = a.out_dir / "split.json"
    if split_path.exists():  # val.jsonl ต้องตรงกับ split.json ทั้ง id และ sha256
        want = [(v["id"], v["sha256"]) for v in json.loads(split_path.read_text(encoding="utf-8"))["val"]]
        got = [(r["id"], C.sha256_text(r["instruction"].strip())) for r in rows]
        if want != got:
            raise SystemExit(f"val.jsonl ไม่ตรงกับ {split_path}")
    elif not a.dry_run:
        raise SystemExit(f"ไม่พบ {split_path} · รัน prepare_data.py ก่อน")
    if a.dry_run:
        rows = rows[::max(1, len(rows) // 32)][:32]
    elif len(rows) != C.N_VAL:
        raise SystemExit(f"val ต้องมี {C.N_VAL} แถว ได้ {len(rows)}")
    return rows


# ---------------------------------------------------------------- เรียก NGINX แบบสตรีม
def connect(base_url, timeout):
    u = urllib.parse.urlsplit(base_url)
    cls = http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection
    return cls(u.hostname, u.port or (443 if u.scheme == "https" else 80), timeout=timeout), u.path.rstrip("/")


def check_models(a, key):
    conn, prefix = connect(a.base_url, 10)
    try:
        conn.request("GET", prefix + "/v1/models", headers={"Authorization": f"Bearer {key}"})
        r = conn.getresponse()
        body = r.read()
        if r.status != 200:
            raise SystemExit(f"GET /v1/models ผ่าน NGINX ได้ HTTP {r.status}")
        ids = [m["id"] for m in json.loads(body)["data"]]
    finally:
        conn.close()
    print(f"models via NGINX (upstream {r.getheader('X-Upstream')}): {ids}", flush=True)
    missing = [a.model_names[m] for m in a.models if a.model_names[m] not in ids]
    if missing:
        print(f"WARN: replica นี้ไม่มีโมเดล {missing}", flush=True)


def stream_chat(a, key, model, system_prompt, text):
    """คืน (status, request_id, x_upstream, t_send, t_recv, raw, error)"""
    body = json.dumps({
        "model": model,
        "messages": C.build_messages(system_prompt, text),
        "stream": True, "temperature": 0, "max_tokens": C.MAX_TOKENS,
        "logprobs": True, "top_logprobs": 1, "stream_options": {"include_usage": True},
    }).encode("utf-8")
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json", "Accept": "text/event-stream"}
    status, rid, ups, err = 0, None, None, None
    text_out, tokens, usage, done = "", [], None, False
    conn, prefix = connect(a.base_url, a.timeout)
    t_send = time.time()
    deadline = t_send + a.timeout
    try:
        conn.request("POST", prefix + "/v1/chat/completions", body=body, headers=headers)
        resp = conn.getresponse()
        status = resp.status
        rid, ups = resp.getheader("X-Request-Id"), resp.getheader("X-Upstream")
        if status != 200:
            resp.read()
            err = f"http_{status}"
        else:
            while True:
                left = deadline - time.time()
                if left <= 0:
                    raise socket.timeout()
                if conn.sock is not None:
                    conn.sock.settimeout(left)
                line = resp.readline()
                if not line:
                    break
                line = line.decode("utf-8", "replace").strip()
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    done = True
                    break
                chunk = json.loads(data)
                if chunk.get("usage"):
                    usage = chunk["usage"]
                for ch in chunk.get("choices") or []:
                    if ch.get("index", 0) != 0:
                        continue
                    content = (ch.get("delta") or {}).get("content") or ""
                    start, pos = len(text_out), len(text_out)
                    for t in ((ch.get("logprobs") or {}).get("content") or []):
                        tok = t.get("token") or ""
                        lp = float(t.get("logprob", 0.0))
                        if not math.isfinite(lp):
                            lp = -9999.0
                        end = pos + len(tok)
                        if content:  # ตำแหน่งตัวอักษรเริ่มใหม่ทุก chunk (กันคลาดจาก token ที่ถอดรหัสไม่ครบ)
                            end = min(end, start + len(content))
                        tokens.append((pos, end, tok, lp))
                        pos = end
                    text_out += content
            if not done:
                err = "stream_broken"
    except socket.timeout:
        status, err = 0, "timeout"
    except (OSError, http.client.HTTPException) as e:
        if status == 200:
            err = "stream_broken"
        else:
            status, err = 0, f"connect: {e}"
    except ValueError as e:
        err = f"bad_chunk: {e}"
    finally:
        conn.close()
    t_recv = time.time()
    raw = {"text": text_out, "logprobs": C.category_logprobs(text_out, tokens),
           "completion_tokens": (usage or {}).get("completion_tokens")}
    return status, rid, ups, t_send, t_recv, raw, err


# ---------------------------------------------------------------- รัน
def run_model(a, key, system_prompt, label, rows, out_f, lock, done_ids):
    model = a.model_names[label]
    todo = [r for r in rows if (label, r["id"]) not in done_ids]
    print(f"== {label} ({model}) · {len(todo)} แถว · concurrency {a.concurrency}", flush=True)
    counter = {"n": 0, "err": 0}
    t0 = time.time()

    def one(r):
        status, rid, ups, ts, tr, raw, err = stream_chat(a, key, model, system_prompt, r["instruction"])
        answer = None
        if err is None:
            answer = C.answer_from_raw(raw)
            if answer is None:
                err = "unparseable_json"
        rec = {"tag": C.TAG, "id": r["id"], "model": label, "request_id": rid, "x_upstream": ups,
               "t_send": C.utc_now_iso(ts), "t_recv": C.utc_now_iso(tr), "status": status,
               "raw": raw, "answer": answer, "truth": C.truth_answer(r), "error": err}
        with lock:
            out_f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            out_f.flush()
            counter["n"] += 1
            counter["err"] += err is not None
            if counter["n"] % 50 == 0 or counter["n"] == len(todo):
                print(f"[{label}] {counter['n']}/{len(todo)} errors={counter['err']} "
                      f"({time.time() - t0:.0f}s)", flush=True)

    with ThreadPoolExecutor(max_workers=a.concurrency) as ex:
        list(ex.map(one, todo))


def metrics_from_file(path, labels):
    recs = C.read_jsonl(path)
    out = {}
    for label in labels:
        rs = [r for r in recs if r["model"] == label]
        if not rs:
            continue
        ids = [r["id"] for r in rs]
        m = C.compute_metrics([(r["truth"]["category"], r["truth"]["intent"], r["answer"]) for r in rs])
        m.update({"lines": len(rs), "duplicate_ids": len(ids) - len(set(ids)),
                  "errors": dict(Counter(r["error"].split(":")[0] for r in rs if r["error"])),
                  "x_upstream": dict(Counter(r["x_upstream"] for r in rs)),
                  "mean_conf_pct": round(sum(r["answer"]["conf_pct"] for r in rs if r["answer"]) /
                                         max(1, sum(1 for r in rs if r["answer"])), 1)})
        out[label] = m
    return out


def report(a, path):
    ms = metrics_from_file(path, ["baseline", "trained"])
    summary = {"tag": C.TAG, "file": str(path), "formula": "โจทย์หัวข้อ 6 · null หรือหมวดนอก 11 หมวด = ผิด (FN · ไม่เป็น FP)",
               "models": ms, "computed_utc": C.utc_now_iso()}
    if "baseline" in ms and "trained" in ms:
        summary["delta_macro_f1"] = round(ms["trained"]["macro_f1_unrounded"] - ms["baseline"]["macro_f1_unrounded"], 4)
    C.write_json(a.out_dir / "val_metrics.json", summary)
    print("\n| model | M | macro_f1_category | acc_intent | json_valid_pct | errors | x_upstream |")
    print("|---|---:|---:|---:|---:|---|---|")
    for label, m in ms.items():
        print(f"| {label} | {m['M']} | {m['macro_f1_category']:.3f} | {m['acc_intent']:.1f} | {m['json_valid_pct']:.1f} "
              f"| {m['errors'] or 0} | {m['x_upstream']} |")
    if "delta_macro_f1" in summary:
        print(f"\ntrained − baseline (macro_f1_category) = {summary['delta_macro_f1']:+.4f}")
    print(f"wrote {a.out_dir / 'val_metrics.json'}")


def main():
    a = parse_args()
    a.out_dir.mkdir(parents=True, exist_ok=True)
    path = a.out_dir / "val_predictions.jsonl"
    if a.metrics_only:
        report(a, path)
        return
    key = api_key(a)
    system_prompt = C.load_system_prompt()
    rows = load_val(a)
    done_ids = set()
    if path.exists() and path.stat().st_size:
        if a.resume:
            done_ids = {(r["model"], r["id"]) for r in C.read_jsonl(path)}
        elif not a.overwrite:
            raise SystemExit(f"{path} มีอยู่แล้ว · ใช้ --resume หรือ --overwrite")
    if not a.no_check_models:
        check_models(a, key)
    lock = threading.Lock()
    with open(path, "a" if a.resume else "w", encoding="utf-8") as out_f:
        for label in a.models:
            run_model(a, key, system_prompt, label, rows, out_f, lock, done_ids)
    report(a, path)


if __name__ == "__main__":
    main()
