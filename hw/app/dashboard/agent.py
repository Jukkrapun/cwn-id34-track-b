#!/usr/bin/env python3
"""Live Training Dashboard · ตัวเก็บข้อมูลบนเครื่องที่เช่า (stdlib · อ่านอย่างเดียว · ฟังเฉพาะ 127.0.0.1)

GET /api/state → JSON ที่หน้า dashboard ใช้ (เปิดผ่าน SSH tunnel จากเครื่องเรา)
- gpus: nvidia-smi ทุก 2 วินาที (util · หน่วยความจำ · อุณหภูมิ · กำลังไฟ) + ประวัติ util 120 วินาที
- phase: ~/hw/PHASE · evidence_sha: commit แบบสั้นล่าสุดของ ~/evidence · nonce · tag
- train: train-log.csv (ย่อเหลือ ≤ 600 จุด) · val-log.csv ทุก epoch
- eval: ช่วง eval · จำนวนที่ตอบแล้ว ÷ ทั้งหมด · error · จำนวนคำตอบต่อ upstream ของ
  baseline_predictions.jsonl · predictions.jsonl (และ val_predictions.jsonl ของ M3)
ไม่มีค่า API key ไม่อ่าน .env · ไม่เขียนไฟล์ใด

ใช้ (บนเครื่องที่เช่า)
  nohup python3 dashboard/agent.py --port 8765 > ~/dashboard-agent.log 2>&1 &
  # เครื่องเรา: ssh -N -L 8765:127.0.0.1:8765 -p <port> root@<host>
"""
import argparse
import csv
import json
import os
import subprocess
import sys
import threading
import time
from collections import Counter, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP / "ai" / "train"))
try:
    import common as C  # TAG · NONCE · HW_DIR ชุดเดียวกับสคริปต์เทรน
    TAG, NONCE, HW_DIR = C.TAG, C.NONCE, C.HW_DIR
except Exception:  # noqa: BLE001  (agent ต้องเปิดได้แม้ไม่มีโค้ดเทรน)
    TAG, NONCE = "hw-34b-cy2t4i", "cy2t4i7na6m0"
    HW_DIR = Path(os.environ.get("HW_DIR", str(Path.home() / "hw")))

MAX_POINTS = 600
GPU_EVERY_S = 2.0
HISTORY_S = 120


def utc_iso(t=None):
    t = time.time() if t is None else t
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t)) + f".{int((t % 1) * 1000):03d}Z"


class Cached:
    """อ่านไฟล์ใหม่เมื่อ mtime หรือขนาดเปลี่ยนเท่านั้น"""

    def __init__(self, fn):
        self.fn, self.key, self.val = fn, None, None

    def get(self, path):
        try:
            st = path.stat()
            key = (st.st_mtime_ns, st.st_size)
        except OSError:
            return None
        if key != self.key:
            try:
                self.val = self.fn(path)
                self.key = key
            except Exception as e:  # noqa: BLE001  (ไฟล์กำลังถูกเขียน: ใช้ค่าเดิม)
                print(f"read {path}: {e}", file=sys.stderr)
        return self.val


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def read_train(path):
    with open(path, newline="", encoding="utf-8") as f:
        rows = [(int(r["step"]), num(r["epoch"]), num(r["train_loss"]), num(r["lr"]), r["ts_utc"])
                for r in csv.DictReader(f) if r.get("step") and num(r.get("train_loss")) is not None]
    stride = max(1, -(-len(rows) // MAX_POINTS))
    pts = rows[::stride]
    if rows and pts[-1] is not rows[-1]:
        pts.append(rows[-1])
    last = rows[-1] if rows else None
    return {"steps": len(rows), "points": [[s, round(l, 5)] for s, _, l, _, _ in pts],
            "last": None if last is None else {"step": last[0], "epoch": last[1], "train_loss": last[2],
                                               "lr": last[3], "ts_utc": last[4]},
            "first_ts": rows[0][4] if rows else None}


def read_val(path):
    with open(path, newline="", encoding="utf-8") as f:
        return [{"epoch": num(r["epoch"]), "step": int(float(r["step"])), "val_loss": num(r["val_loss"]),
                 "val_metric": num(r["val_metric"]), "ts_utc": r["ts_utc"]} for r in csv.DictReader(f) if r.get("step")]


def read_preds(path):
    by = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            try:
                r = json.loads(line)
            except ValueError:
                continue  # บรรทัดที่กำลังเขียน
            m = by.setdefault(r.get("model", "?"), {"done": 0, "errors": 0, "ups": Counter(), "ids": set()})
            m["ids"].add(r.get("id"))
            m["done"] += 1
            m["errors"] += r.get("error") is not None
            for u in (r.get("x_upstream") or "none").split(", ")[-1:]:
                m["ups"][u] += 1
    return {k: {"done": v["done"], "unique": len(v["ids"]), "errors": v["errors"],
                "upstreams": dict(sorted(v["ups"].items()))} for k, v in by.items()}


def count_manifest(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        return sum(1 for r in csv.DictReader(f) if (r.get("id") or "").strip())


class State:
    def __init__(self, hw_dir, evidence, nvidia_smi):
        self.hw = Path(hw_dir).expanduser()
        self.evidence = Path(evidence).expanduser()
        self.nvidia_smi = nvidia_smi
        self.lock = threading.Lock()
        self.gpus, self.gpu_err, self.gpu_ts = [], None, None
        self.hist = deque()
        self.sha, self.sha_ts = None, 0.0
        self.train, self.val = Cached(read_train), Cached(read_val)
        self.preds = {k: Cached(read_preds) for k in ("baseline", "trained", "val")}
        self.manifest = Cached(count_manifest)

    # -------------------------------------------------------- nvidia-smi
    def poll_gpus(self):
        q = "index,name,uuid,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw"
        while True:
            t = time.time()
            try:
                out = subprocess.run([self.nvidia_smi, f"--query-gpu={q}", "--format=csv,noheader,nounits"],
                                     capture_output=True, text=True, timeout=10, check=True).stdout
                gpus = []
                for line in out.strip().splitlines():
                    f = [x.strip() for x in line.split(",")]
                    gpus.append({"index": int(f[0]), "name": f[1], "uuid": f[2][-8:], "util": num(f[3]),
                                 "mem_used": num(f[4]), "mem_total": num(f[5]), "temp": num(f[6]), "power": num(f[7])})
                with self.lock:
                    self.gpus, self.gpu_err, self.gpu_ts = gpus, None, t
                    self.hist.append([round(t, 1)] + [g["util"] for g in gpus])
                    while self.hist and self.hist[0][0] < t - HISTORY_S:
                        self.hist.popleft()
            except Exception as e:  # noqa: BLE001
                with self.lock:
                    self.gpu_err = f"{type(e).__name__}: {e}"[:200]
            time.sleep(max(0.2, GPU_EVERY_S - (time.time() - t)))

    def evidence_sha(self):
        if time.time() - self.sha_ts > 5:
            self.sha_ts = time.time()
            try:
                self.sha = subprocess.run(["git", "-C", str(self.evidence), "rev-parse", "--short", "HEAD"],
                                          capture_output=True, text=True, timeout=5).stdout.strip() or None
            except Exception:  # noqa: BLE001
                self.sha = None
        return self.sha

    def snapshot(self):
        r = self.hw / "results"
        try:
            phase = (self.hw / "PHASE").read_text(encoding="utf-8").strip() or None
        except OSError:
            phase = None
        total = None
        for m in (self.hw / "hidden_eval" / "manifest.csv", r / "quality" / "manifest.csv"):
            total = self.manifest.get(m) if m.exists() else None
            if total:
                break
        files = {"baseline": r / "quality" / "baseline_predictions.jsonl",
                 "trained": r / "quality" / "predictions.jsonl",
                 "val": r / "train" / "val_predictions.jsonl"}
        ev = {}
        for k, p in files.items():
            got = self.preds[k].get(p) or {}
            if k == "val":
                ev["val"] = {m: dict(v, total=800) for m, v in got.items()}
            else:
                v = got.get(k) or {"done": 0, "unique": 0, "errors": 0, "upstreams": {}}
                ev[k] = dict(v, total=total, file=p.name, exists=p.exists())
        with self.lock:
            gpus, gerr, gts, hist = list(self.gpus), self.gpu_err, self.gpu_ts, list(self.hist)
        return {"utc": utc_iso(), "tag": TAG, "nonce": NONCE, "phase": phase, "evidence_sha": self.evidence_sha(),
                "gpus": gpus, "gpu_error": gerr, "gpu_ts": utc_iso(gts) if gts else None, "gpu_history": hist,
                "train": self.train.get(r / "train" / "train-log.csv"), "val": self.val.get(r / "train" / "val-log.csv"),
                "eval": ev}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--bind", default="127.0.0.1", help="ฟังเฉพาะ loopback · เข้าผ่าน SSH tunnel")
    ap.add_argument("--hw-dir", default=str(HW_DIR))
    ap.add_argument("--evidence", default=str(Path.home() / "evidence"))
    ap.add_argument("--nvidia-smi", default="/usr/bin/nvidia-smi")
    a = ap.parse_args()
    st = State(a.hw_dir, a.evidence, a.nvidia_smi)
    threading.Thread(target=st.poll_gpus, daemon=True).start()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.path.split("?")[0] != "/api/state":
                self.send_error(404)
                return
            body = json.dumps(st.snapshot(), ensure_ascii=False).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    srv = ThreadingHTTPServer((a.bind, a.port), Handler)
    print(f"dashboard agent on http://{a.bind}:{a.port}/api/state · HW_DIR={st.hw}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
