#!/usr/bin/env python3
"""C2 · วัดคุณภาพบนชุดวัดผลลับ 200 ข้อความ ผ่าน NGINX บนเครื่องที่เช่า (ช่วง phase = eval)

- ส่งทุกรายการไปที่ http://127.0.0.1:8080/v1/chat/completions (NGINX ของระบบแบบที่ 3 · ห้ามเรียก upstream ตรง)
  ตามลำดับ ORDER จาก nonce · ส่งพร้อมกัน 4 คำขอ · **1 คำขอต่อ 1 รายการ ไม่ส่งซ้ำ** · timeout 60 วินาที (ถึง [DONE])
- คำขอเหมือน Dispatcher และ M3 ทุกช่อง: ใช้ stream_chat ของ ai/train/eval_val.py · system prompt จาก ai/prompt.md
  · temperature 0 · max_tokens 256 · logprobs + top_logprobs 1 · stream_options.include_usage
- 2 รอบตามลำดับ: Baseline (Qwen/Qwen3-4B-Instruct-2507 ไม่ใส่ adapter) → baseline_predictions.jsonl
  แล้วโมเดลที่เทรน (LoRA ชื่อ trained ของ cluster.sh หรือ triage) → predictions.jsonl
- เขียน 1 บรรทัดทันทีที่ได้คำตอบ (schema predictions.jsonl ของโจทย์กลาง) · request_id · x_upstream อ่านจาก header จริง
  · ไม่สำเร็จ (HTTP ไม่ใช่ 200 · เกิน 60 วินาที · สตรีมขาด · แปลงไม่ได้) → answer = null และบันทึก error ห้ามตัดทิ้ง

กันส่งซ้ำ: ก่อนส่งแต่ละรายการจะจด id ลง ~/hw/state/eval_hidden_<model>.sent
  ถ้า process ตายกลางทาง ใช้ --resume: รายการที่มีผลแล้วข้าม · รายการที่ส่งไปแล้วแต่ไม่มีผล บันทึกเป็น error
  "not_recorded" โดยไม่ส่งใหม่ · ที่เหลือส่งตามปกติ

ใช้ (บนเครื่องที่เช่า · echo eval > ~/hw/PHASE · cluster.sh start c3 แล้ว)
  AI_API_KEY=... python3 ai/eval/eval_hidden.py --hidden-dir ~/hw/hidden_eval
  python3 ai/eval/eval_hidden.py --key-file ~/hw/.ai_api_key --models trained --resume
  python3 ai/eval/eval_hidden.py --check                    # ตรวจไฟล์ผลกับ manifest (ไม่เรียก server)
  python3 ai/eval/eval_hidden.py --dry-run --limit 8        # ลองยิง 8 รายการ เขียนลง ~/hw/dryrun/quality/
"""
import argparse
import json
import os
import shutil
import sys
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hidden_set as H  # noqa: E402
import eval_val as EV  # noqa: E402  (ai/train อยู่ใน sys.path จาก hidden_set)

C = H.C
OUT_FILES = {"baseline": "baseline_predictions.jsonl", "trained": "predictions.jsonl"}
CONCURRENCY = 4
TIMEOUT_S = 60.0


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", default=H.DEFAULT_BASE_URL, help="NGINX ของระบบแบบที่ 3 (ห้ามชี้ 8001/8002)")
    ap.add_argument("--hidden-dir", default=str(H.HIDDEN_DIR), help="โฟลเดอร์ที่มี manifest.csv และ <id>.txt")
    ap.add_argument("--key-file", default=None, help="ไฟล์ API key บรรทัดเดียว (ถ้าไม่ตั้ง AI_API_KEY)")
    ap.add_argument("--models", default="baseline,trained", help="ลำดับรอบ (ค่าเริ่มต้น Baseline ก่อน)")
    ap.add_argument("--baseline-model", default="baseline", help="ชื่อโมเดล Baseline ใน vLLM")
    ap.add_argument("--trained-model", default="trained",
                    help="ชื่อ LoRA ใน vLLM · ค่าเริ่มต้นเลือก trained หรือ triage ตามที่ server มี")
    ap.add_argument("--out-dir", default=None, help="ค่าเริ่มต้น ~/hw/results/quality (dry-run: ~/hw/dryrun/quality)")
    ap.add_argument("--state-dir", default=None, help="ที่เก็บรายการที่ส่งแล้ว (ค่าเริ่มต้น ~/hw/state)")
    ap.add_argument("--resume", action="store_true", help="ทำต่อจากไฟล์เดิมโดยไม่ส่งรายการที่ส่งไปแล้วซ้ำ")
    ap.add_argument("--check", action="store_true", help="ตรวจไฟล์ผลกับ manifest แล้วจบ")
    ap.add_argument("--dry-run", action="store_true", help="เขียนลง ~/hw/dryrun/quality/ ไม่แตะ results/")
    ap.add_argument("--limit", type=int, default=0, help="ส่งเฉพาะ N รายการแรกของ ORDER (ใช้กับ --dry-run)")
    ap.add_argument("--no-verify", action="store_true", help="ไม่ตรวจ sha256 ของไฟล์ใน hidden_eval")
    a = ap.parse_args()
    if a.limit and not a.dry_run:
        ap.error("--limit ใช้ได้กับ --dry-run เท่านั้น (ไฟล์ผลจริงต้องครบทุก id)")
    root = C.HW_DIR / ("dryrun" if a.dry_run else "results")
    a.out_dir = Path(a.out_dir or root / "quality").expanduser()
    a.state_dir = Path(a.state_dir or C.HW_DIR / ("dryrun/state" if a.dry_run else "state")).expanduser()
    a.models = [m.strip() for m in a.models.split(",") if m.strip()]
    bad = [m for m in a.models if m not in OUT_FILES]
    if bad:
        ap.error(f"--models รับเฉพาะ baseline,trained (ได้ {bad})")
    return a


# ---------------------------------------------------------------- ไฟล์ผล
def read_records(path):
    if not path.exists():
        return []
    out = []
    with open(path, encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            if line.strip():
                try:
                    out.append(json.loads(line))
                except ValueError:
                    raise SystemExit(f"{path} บรรทัด {n} ไม่ใช่ JSON (ไฟล์เสีย · ห้ามแก้มือ)")
    return out


def check_file(path, label, order):
    """ครบทุก id ใน manifest · ไม่ซ้ำ · ช่องตาม schema · คืนสรุป"""
    recs = read_records(path)
    ids = [r.get("id") for r in recs]
    want = set(order)
    problems = []
    dup = [i for i, c in Counter(ids).items() if c > 1]
    if dup:
        problems.append(f"id ซ้ำ {len(dup)} ตัว เช่น {dup[:3]}")
    missing = want - set(ids)
    if missing:
        problems.append(f"ขาด {len(missing)} id")
    extra = set(ids) - want
    if extra:
        problems.append(f"มี id นอก manifest {len(extra)} ตัว")
    keys = {"tag", "id", "model", "request_id", "x_upstream", "t_send", "t_recv", "status", "raw", "answer", "error"}
    for r in recs:
        if set(r) != keys:
            problems.append(f"{r.get('id')}: ช่องไม่ตรง schema {sorted(set(r) ^ keys)}")
            break
        if r["model"] != label or r["tag"] != H.TAG:
            problems.append(f"{r['id']}: model/tag ผิด")
            break
        if (r["error"] is None) != (r["answer"] is not None):
            problems.append(f"{r['id']}: error กับ answer ไม่สอดคล้อง")
            break
    errors = Counter((r["error"] or "").split(":")[0] for r in recs if r.get("error"))
    ups = Counter(r.get("x_upstream") for r in recs)
    return {"file": str(path), "lines": len(recs), "expected": len(order), "errors": dict(errors),
            "x_upstream": dict(ups), "problems": problems, "ok": not problems}


# ---------------------------------------------------------------- รัน 1 รอบ
def paths(a, label):
    return a.out_dir / OUT_FILES[label], a.state_dir / f"eval_hidden_{label}.sent"


def refuse_resend(a, labels):
    """ตรวจก่อนเรียก server ใด ๆ: มีผลหรือเคยส่งแล้ว ต้องใส่ --resume (ไม่ส่งรายการเดิมซ้ำ)"""
    if a.resume:
        return
    for label in labels:
        path, journal = paths(a, label)
        if path.exists() and path.stat().st_size:
            raise SystemExit(f"{path} มีผลอยู่แล้ว · ห้ามส่งซ้ำ: ใช้ --resume หรือย้ายไฟล์ออกถ้าเป็นการทดลอง")
        if journal.exists() and journal.stat().st_size:
            raise SystemExit(f"{journal} บอกว่าเคยส่งรอบ {label} แล้ว · ใช้ --resume (ไม่ส่งซ้ำ) หรือลบไฟล์นั้นถ้าเป็นการทดลอง")


def run_round(a, key, system_prompt, label, model, order, texts):
    path, journal = paths(a, label)
    a.state_dir.mkdir(parents=True, exist_ok=True)
    prev = read_records(path)
    done = {r["id"] for r in prev}
    sent = set(journal.read_text(encoding="utf-8").split()) if journal.exists() else set()
    lost = [i for i in order if i in sent and i not in done]
    todo = [i for i in order if i not in sent and i not in done]
    print(f"== {label} · model={model} · ORDER {len(order)} รายการ · มีผลแล้ว {len(done)} · "
          f"ส่งแล้วไม่มีผล {len(lost)} · จะส่ง {len(todo)} · พร้อมกัน {CONCURRENCY}", flush=True)

    lock = threading.Lock()
    counter = {"n": 0, "err": 0}
    t0 = time.time()
    net = SimpleNamespace(base_url=a.base_url, timeout=TIMEOUT_S)

    with open(path, "a", encoding="utf-8") as out, open(journal, "a", encoding="utf-8") as jf:
        def write(rec):
            with lock:
                out.write(json.dumps(rec, ensure_ascii=False) + "\n")
                out.flush()
                counter["n"] += 1
                counter["err"] += rec["error"] is not None
                n = counter["n"]
                if n % 20 == 0 or n == len(todo) + len(lost):
                    print(f"[{label}] {n}/{len(todo) + len(lost)} errors={counter['err']} "
                          f"({time.time() - t0:.0f}s)", flush=True)

        for i in lost:  # ส่งไปแล้วแต่ process ตายก่อนบันทึก → บันทึกเป็นตอบไม่สำเร็จ ไม่ส่งซ้ำ
            now = H.iso(time.time())
            write({"tag": H.TAG, "id": i, "model": label, "request_id": None, "x_upstream": None,
                   "t_send": now, "t_recv": now, "status": 0,
                   "raw": {"text": "", "logprobs": [], "completion_tokens": None},
                   "answer": None, "error": "not_recorded: sent before a crash, not resent"})

        def one(i):
            with lock:  # จดก่อนส่ง · ถ้าตายหลังบรรทัดนี้ รายการนี้จะไม่ถูกส่งซ้ำ
                jf.write(i + "\n")
                jf.flush()
                os.fsync(jf.fileno())
            status, rid, ups, ts, tr, raw, err = EV.stream_chat(net, key, model, system_prompt, texts[i])
            answer = None
            if err is None:
                answer = C.answer_from_raw(raw)
                if answer is None:
                    err = "unparseable_json"
            write({"tag": H.TAG, "id": i, "model": label, "request_id": rid, "x_upstream": ups,
                   "t_send": H.iso(ts), "t_recv": H.iso(tr), "status": status,
                   "raw": raw, "answer": answer, "error": err})

        # executor หยิบงานตามลำดับที่ส่งเข้า → คำขอออกตามลำดับ ORDER ทีละไม่เกิน 4
        with ThreadPoolExecutor(max_workers=CONCURRENCY) as ex:
            for f in [ex.submit(one, i) for i in todo]:
                f.result()
    return path


def report(a, order, labels):
    ok = True
    for label in labels:
        path = a.out_dir / OUT_FILES[label]
        if not path.exists():
            print(f"{label}: ไม่มี {path}")
            ok = False
            continue
        s = check_file(path, label, order)
        ok &= s["ok"]
        print(f"{label}: {s['lines']}/{s['expected']} บรรทัด · errors {s['errors'] or 0} · "
              f"x_upstream {s['x_upstream']} · {'OK' if s['ok'] else 'ไม่ผ่าน: ' + '; '.join(s['problems'])}")
    return ok


def main():
    a = parse_args()
    order, texts, manifest = H.load_hidden(a.hidden_dir, verify=not a.no_verify)
    if a.limit:
        order = order[:a.limit]
    if a.check:
        sys.exit(0 if report(a, order, a.models) else 1)
    H.check_base_url(a.base_url)
    refuse_resend(a, a.models)
    key = H.api_key(a.key_file)
    system_prompt = C.load_system_prompt()
    served, ups = H.served_models(a.base_url, key)
    print(f"models via NGINX (upstream {ups}): {served}", flush=True)
    names = {"baseline": a.baseline_model, "trained": a.trained_model}
    models = {label: H.resolve_model(names[label], served) for label in a.models}  # ตรวจครบก่อนส่งคำขอแรก
    a.out_dir.mkdir(parents=True, exist_ok=True)
    if not a.dry_run and not (a.out_dir / "manifest.csv").exists():
        shutil.copyfile(manifest, a.out_dir / "manifest.csv")  # commit เฉพาะ manifest.csv ลง results/quality/
    for label in a.models:
        run_round(a, key, system_prompt, label, models[label], order, texts)
    sys.exit(0 if report(a, order, a.models) else 1)


if __name__ == "__main__":
    main()
