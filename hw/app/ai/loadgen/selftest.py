#!/usr/bin/env python3
"""ทดสอบ eval_hidden.py · loadgen.py · summarize.py · failover.py โดยไม่ใช้ GPU (stdlib + aiohttp)

จำลองบนเครื่องเดียวในโฟลเดอร์ชั่วคราว (HW_DIR ชั่วคราว · ลบเองเมื่อจบ):
- vLLM จำลอง 3 ตัว (subprocess): /v1/models · /v1/chat/completions แบบสตรีม chunked + usage + logprobs
  ข้อความที่มี poison → 500 · cut → ปิดสตรีมก่อน [DONE] · short → completion_tokens = 1
- NGINX จำลอง (subprocess): ตรวจ Bearer · least_conn · X-Request-Id 32 hex · X-Upstream (ลองซ้ำ = "a, b")
  · ลองตัวถัดไปเมื่อเชื่อมต่อไม่ได้ (max_fails=1 fail_timeout=30s) · upstream ตายกลางสตรีม → ตัดสตรีมฝั่ง client
  · access log รูปแบบ hw ของโจทย์
ทุก process ที่เปิดถูกปิดก่อนจบ (finally)

ใช้
  python3 ai/loadgen/selftest.py                 # ทุกชุด (~80 วินาที)
  python3 ai/loadgen/selftest.py --only eval      # eval | load | failover
"""
import argparse
import hashlib
import http.client
import http.server
import json
import os
import secrets
import shutil
import signal
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parents[1]
KEY = "selftest-key-not-secret"
BASE_MODEL = "Qwen/Qwen3-4B-Instruct-2507"
CATS = ["ACCOUNT", "ORDER", "REFUND", "CONTACT", "INVOICE", "PAYMENT"]


# ================================================================ vLLM จำลอง
class Threaded(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 1024


def serve_upstream(port, tokens, delay, ttft):
    class U(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def _json(self, code, obj):
            b = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def do_GET(self):
            if self.path == "/v1/models":
                self._json(200, {"data": [{"id": BASE_MODEL}, {"id": "trained"}]})
            else:
                self._json(404, {"error": "nf"})

        def chunk(self, s):
            b = s.encode()
            self.wfile.write(b"%x\r\n%s\r\n" % (len(b), b))
            self.wfile.flush()

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            if body["model"] not in (BASE_MODEL, "trained"):
                return self._json(404, {"error": "model not found"})
            text = body["messages"][-1]["content"]
            if "poison" in text:
                return self._json(500, {"error": "poison"})
            cat = CATS[int(hashlib.sha256(text.encode()).hexdigest(), 16) % len(CATS)]
            content = json.dumps({"category": cat, "intent": "x_" + cat.lower(), "reply": "ok " * 20})
            n = 1 if "short" in text else tokens
            step = max(1, len(content) // n) if n > 1 else len(content)
            pieces = [content[i:i + step] for i in range(0, len(content), step)][:n]
            pieces[-1] += content[sum(map(len, pieces)):]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()

            def ev(obj):
                self.chunk("data: " + json.dumps(obj) + "\n\n")

            time.sleep(ttft)
            ev({"choices": [{"index": 0, "delta": {"role": "assistant", "content": ""}, "logprobs": None}]})
            for k, p in enumerate(pieces):
                if "cut" in text and k == 3:
                    self.connection.shutdown(socket.SHUT_RDWR)  # ตายกลางสตรีม: ไม่มี chunk ปิด
                    self.close_connection = True
                    return
                lp = {"content": [{"token": p, "logprob": -0.01, "top_logprobs": []}]} if body.get("logprobs") else None
                ev({"choices": [{"index": 0, "delta": {"content": p}, "logprobs": lp, "finish_reason": None}]})
                time.sleep(delay)
            ev({"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
            if (body.get("stream_options") or {}).get("include_usage"):
                ev({"choices": [], "usage": {"prompt_tokens": 50, "completion_tokens": len(pieces),
                                             "total_tokens": 50 + len(pieces)}})
            self.chunk("data: [DONE]\n\n")
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()

    Threaded(("127.0.0.1", port), U).serve_forever()


# ================================================================ NGINX จำลอง
def serve_proxy(port, upstreams, log_path, fail_timeout):
    lock = threading.Lock()
    active = {u: 0 for u in upstreams}
    down_until = {u: 0.0 for u in upstreams}
    logf = open(log_path, "a", encoding="utf-8")

    def pick(exclude):
        with lock:
            now = time.time()
            live = [u for u in upstreams if u not in exclude and down_until[u] <= now]
            if not live:
                return None
            u = min(live, key=lambda x: (active[x], upstreams.index(x)))
            active[u] += 1
            return u

    def release(u):
        with lock:
            active[u] -= 1

    class P(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def handle_one(self, method):
            t0 = time.time()
            rid = secrets.token_hex(16)
            n = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(n) if n else None
            tried, status = [], 0
            try:
                if self.headers.get("Authorization") != f"Bearer {KEY}":
                    status = 401
                    return self.simple(401, rid, None)
                resp = conn = None
                for _ in range(2):  # proxy_next_upstream_tries 2
                    u = pick(tried)
                    if u is None:
                        break
                    tried.append(u)
                    try:
                        host, p = u.split(":")
                        conn = http.client.HTTPConnection(host, int(p), timeout=90)
                        conn.request(method, self.path, body=body, headers={"Content-Type": "application/json"})
                        resp = conn.getresponse()
                        break
                    except OSError:
                        release(u)
                        with lock:
                            down_until[u] = time.time() + fail_timeout
                        resp = None
                if resp is None:
                    status = 502
                    return self.simple(502, rid, ", ".join(tried) or None)
                status = resp.status
                self.send_response(resp.status)
                self.send_header("Content-Type", resp.getheader("Content-Type") or "application/json")
                self.send_header("Transfer-Encoding", "chunked")
                self.send_header("X-Request-Id", rid)
                self.send_header("X-Upstream", ", ".join(tried))
                self.end_headers()
                try:
                    while True:
                        b = resp.read1(65536)
                        if not b:
                            break
                        self.wfile.write(b"%x\r\n%s\r\n" % (len(b), b))
                        self.wfile.flush()
                    self.wfile.write(b"0\r\n\r\n")
                    self.wfile.flush()
                except (http.client.HTTPException, ValueError, OSError):
                    # ส่ง header ไปแล้ว: ไม่นับเป็น max_fails (ครั้งถัดไปที่ต่อไม่ติดจึงนับ) เหมือน NGINX
                    self.close_connection = True  # upstream ตายกลางสตรีม → ตัด client โดยไม่ส่ง chunk ปิด
                    try:
                        self.connection.shutdown(socket.SHUT_RDWR)
                    except OSError:
                        pass
                finally:
                    release(tried[-1])
                    conn.close()
            finally:
                with lock:
                    logf.write(f"{rid}|{time.time():.3f}|{', '.join(tried) or '-'}|-|{time.time() - t0:.3f}|"
                               f"{status}|{method}|{self.path}|hw-34b-cy2t4i\n")
                    logf.flush()

        def simple(self, code, rid, ups):
            self.send_response(code)
            self.send_header("Content-Length", "0")
            self.send_header("X-Request-Id", rid)
            if ups:
                self.send_header("X-Upstream", ups)
            self.end_headers()

        def do_GET(self):
            self.handle_one("GET")

        def do_POST(self):
            self.handle_one("POST")

    Threaded(("127.0.0.1", port), P).serve_forever()


# ================================================================ ตัวช่วยทดสอบ
def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def wait_port(port, t=10):
    end = time.time() + t
    while time.time() < end:
        try:
            socket.create_connection(("127.0.0.1", port), 0.2).close()
            return
        except OSError:
            time.sleep(0.05)
    raise RuntimeError(f"port {port} ไม่ขึ้น")


class Env:
    def __init__(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="b11-selftest-"))
        self.hw = self.tmp / "hw"
        self.procs = []
        self.failures = []
        self.env = dict(os.environ, HW_DIR=str(self.hw), AI_API_KEY=KEY, PYTHONDONTWRITEBYTECODE="1")

    def spawn(self, *args):
        p = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), *map(str, args)],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        self.procs.append(p)
        return p

    def upstream(self, tokens=20, delay=0.01, ttft=0.02):
        port = free_port()
        p = self.spawn("--serve-upstream", port, "--tokens", tokens, "--delay", delay, "--ttft", ttft)
        wait_port(port)
        return port, p

    def proxy(self, ups, log, fail_timeout=30):
        port = free_port()
        self.spawn("--serve-proxy", port, "--upstreams", ",".join(f"127.0.0.1:{u}" for u in ups),
                   "--log", log, "--fail-timeout", fail_timeout)
        wait_port(port)
        return port

    def run(self, script, *args, expect=0, timeout=110):
        cmd = [sys.executable, str(APP / script), *map(str, args)]
        p = subprocess.run(cmd, env=self.env, capture_output=True, text=True, timeout=timeout)
        if (p.returncode == 0) != (expect == 0):
            self.fail(f"{script} {' '.join(map(str, args))} rc={p.returncode}\n{p.stdout[-1500:]}\n{p.stderr[-1500:]}")
        return p

    def check(self, cond, msg):
        print(("  ok   " if cond else "  FAIL ") + msg, flush=True)
        if not cond:
            self.failures.append(msg)

    def fail(self, msg):
        print("  FAIL " + msg, flush=True)
        self.failures.append(msg.splitlines()[0])

    def close(self):
        for p in self.procs:
            if p.poll() is None:
                try:
                    os.killpg(p.pid, signal.SIGKILL)
                except OSError:
                    pass
            p.wait(timeout=5)
        shutil.rmtree(self.tmp, ignore_errors=True)


def make_hidden(d, texts):
    d.mkdir(parents=True, exist_ok=True)
    rows = []
    for k, (i, t) in enumerate(texts.items()):
        raw = (t + "\n").encode()
        (d / f"{i}.txt").write_bytes(raw)
        sha = hashlib.sha256(raw).hexdigest() if k % 2 else hashlib.sha256(t.encode()).hexdigest()
        rows.append(f"{i},{sha}")
    (d / "manifest.csv").write_text("id,sha256\n" + "\n".join(rows) + "\n", encoding="utf-8")


def jl(p):
    return [json.loads(x) for x in Path(p).read_text(encoding="utf-8").splitlines() if x.strip()]


def log_lines(p):
    return Path(p).read_text().splitlines() if Path(p).exists() else []


sys.path.insert(0, str(APP / "ai" / "eval"))


# ================================================================ ชุดทดสอบ
def test_eval(E):
    print("[eval] eval_hidden.py", flush=True)
    import hidden_set as H
    texts = {secrets.token_hex(4): f"customer message number {k} about my order" for k in range(12)}
    make_hidden(E.hw / "hidden_eval", texts)
    order = H.order_ids(list(texts))
    u1, _ = E.upstream(tokens=12, delay=0.005)
    u2, _ = E.upstream(tokens=12, delay=0.005)
    log = E.tmp / "eval_access.log"
    px = E.proxy([u1, u2], log)
    base = f"http://127.0.0.1:{px}"
    q = E.hw / "results" / "quality"

    E.run("ai/eval/eval_hidden.py", "--base-url", f"http://127.0.0.1:8001", expect=1)
    n0 = len(log_lines(log))
    E.run("ai/eval/eval_hidden.py", "--base-url", base, "--trained-model", "nope", expect=1)
    E.check(len(log_lines(log)) == n0 + 1, "ชื่อโมเดลไม่มีจริง → หยุดก่อนส่งรายการใด (มีแค่ GET /v1/models)")

    p = E.run("ai/eval/eval_hidden.py", "--base-url", base)
    for label, fn, model in (("baseline", "baseline_predictions.jsonl", BASE_MODEL),
                             ("trained", "predictions.jsonl", "trained")):
        recs = jl(q / fn)
        E.check(sorted(r["id"] for r in recs) == sorted(order) and len(recs) == len(order),
                f"{fn}: 1 บรรทัดต่อ 1 id ครบ {len(order)} ไม่ซ้ำ")
        E.check(all(r["model"] == label and r["tag"] == "hw-34b-cy2t4i" for r in recs), f"{fn}: model/tag")
        E.check(all(r["status"] == 200 and r["error"] is None and r["answer"] and r["answer"]["conf_pct"] >= 98
                    for r in recs), f"{fn}: answer แปลงได้ · conf_pct จาก logprobs (98–99)")
        E.check(all(len(r["request_id"]) == 32 and r["x_upstream"].startswith("127.0.0.1:") for r in recs),
                f"{fn}: request_id 32 hex · x_upstream จาก header")
        E.check(all(r["raw"]["completion_tokens"] == 12 and r["raw"]["logprobs"] for r in recs),
                f"{fn}: raw.text/logprobs/completion_tokens")
        first4 = [r["id"] for r in sorted(recs, key=lambda r: r["t_send"])[:4]]
        E.check(sorted(first4) == sorted(order[:4]), f"{fn}: ส่งตาม ORDER (4 รายการแรก = ORDER[0:4])")
    posts = [x for x in log_lines(log) if "|POST|" in x]
    E.check(len(posts) == 2 * len(order), f"POST ผ่าน NGINX = {len(posts)} = 2 × {len(order)} (ไม่ส่งซ้ำ)")
    E.check((q / "manifest.csv").exists(), "คัดลอก manifest.csv ลง results/quality/")
    used = {r.get("x_upstream") for r in jl(q / "predictions.jsonl")}
    E.check(len(used) == 2, f"กระจาย 2 upstream: {sorted(used)}")

    n1 = len(log_lines(log))
    E.run("ai/eval/eval_hidden.py", "--base-url", base, expect=1)
    E.check(len(log_lines(log)) == n1, "รันซ้ำโดยไม่ใส่ --resume → ปฏิเสธ ไม่ส่งคำขอใด")
    E.run("ai/eval/eval_hidden.py", "--check")

    # จำลอง process ตาย: ส่ง ORDER[0] ไปแล้ว (มีใน journal) แต่ยังไม่มีผล
    q2, st2 = E.tmp / "q2", E.tmp / "st2"
    st2.mkdir()
    (st2 / "eval_hidden_trained.sent").write_text(order[0] + "\n")
    n2 = len([x for x in log_lines(log) if "|POST|" in x])
    E.run("ai/eval/eval_hidden.py", "--base-url", base, "--models", "trained", "--out-dir", q2,
          "--state-dir", st2, "--resume")
    recs = jl(q2 / "predictions.jsonl")
    lost = [r for r in recs if r["id"] == order[0]]
    E.check(len(recs) == len(order) and lost and lost[0]["error"].startswith("not_recorded") and lost[0]["answer"] is None,
            "--resume: รายการที่ส่งแล้วแต่ไม่มีผล → error not_recorded · ไม่ส่งซ้ำ")
    E.check(len([x for x in log_lines(log) if "|POST|" in x]) - n2 == len(order) - 1, "--resume ส่งเฉพาะที่เหลือ")


def test_load(E):
    print("[load] loadgen.py + summarize.py", flush=True)
    import hidden_set as H
    import summarize as S
    texts = {f"id{k:02d}": f"message {k} where is my refund" for k in range(10)}
    make_hidden(E.hw / "hidden_eval", texts)
    order = H.order_ids(list(texts))
    u1, _ = E.upstream(tokens=30, delay=0.01, ttft=0.05)
    u2, _ = E.upstream(tokens=30, delay=0.01, ttft=0.05)
    log = E.tmp / "load_access.log"
    px = E.proxy([u1, u2], log)
    base = f"http://127.0.0.1:{px}"
    raw = E.hw / "dryrun" / "serving" / "loadgen_raw.jsonl"
    win = ("--warmup", 1, "--measure", 3, "--gap", 0.5)

    E.run("ai/loadgen/loadgen.py", "--config", "c3", "--levels", "1,2", "--warmup", 1, expect=1)  # ไม่ใช่ dry-run
    p = E.run("ai/loadgen/loadgen.py", "--config", "c3", "--dry-run", "--base-url", base, "--levels", "1,2,4", *win)
    recs = jl(raw)
    keys = {"tag", "config", "n", "run", "user", "j", "item_id", "level_start", "t_start", "t_first", "t_end",
            "status", "request_id", "x_upstream", "completion_tokens", "stream_broken", "error"}
    E.check(recs and all(keys <= set(r) and r["tag"] == "hw-34b-cy2t4i" for r in recs), "ช่องครบตาม spec · tag ทุกบรรทัด")
    E.check(all(r["item_id"] == order[(r["user"] + r["j"]) % len(order)] for r in recs), "item = ORDER[(u + j) % len]")
    E.check({r["n"] for r in recs} == {1, 2, 4} and all(r["run"] == 1 for r in recs), "ขั้น 1,2,4 · run 1")
    ok = [r for r in recs if r["error"] is None]
    E.check(len(ok) == len(recs) and all(r["completion_tokens"] == 30 and r["ttft_ms"] >= 50 for r in ok),
            "สำเร็จทุกคำขอ · completion_tokens จาก usage · ttft ≥ ttft ของ mock")
    E.check(all(len(r["request_id"]) == 32 for r in recs), "request_id จาก header")
    rid_log = {x.split("|")[0] for x in log_lines(log)}
    E.check(all(r["request_id"] in rid_log for r in recs), "request_id ทุกบรรทัดพบใน access log")
    E.check(all(H.iso_ms(r["t_start"]) >= H.iso_ms(r["level_start"]) for r in recs), "t_start ≥ level_start")
    s = json.loads(raw.with_name("summary.json").read_text())
    lv = s["c3"]["levels"]
    E.check([x["n"] for x in lv] == [1, 2, 4] and s["c3"]["capacity"] == 4 and all(x["pass"] for x in lv),
            f"summary.json c3 capacity = 4 ({[(x['n'], x['ttft_p95_ms'], x['speed_p5_tps']) for x in lv]})")
    # summarize.py คำนวณซ้ำได้ค่าเดียวกัน (นับเฉพาะ [ls+1, ls+4) ตามหน้าต่าง dry-run)
    rs = [r for r in recs if r["n"] == 2]
    ls = H.iso_ms(rs[0]["level_start"])
    cnt = [r for r in rs if ls + 1000 <= H.iso_ms(r["t_start"]) < ls + 4000]
    E.check(lv[1]["requests"] == len(cnt), f"requests ของ N=2 = {len(cnt)} (นับตาม t_start ในช่วงวัด)")
    xs = sorted(r["ttft_ms"] for r in cnt)
    import math
    E.check(lv[1]["ttft_p95_ms"] == xs[math.ceil(0.95 * len(xs)) - 1], "p95 แบบ nearest-rank")
    E.check(S.nearest_rank(list(range(1, 21)), 95) == 19 and S.nearest_rank(list(range(1, 21)), 5) == 1,
            "nearest-rank ตัวอย่างโจทย์ (20 ค่า → p95 ลำดับ 19 · p5 ลำดับ 1)")

    E.run("ai/loadgen/loadgen.py", "--config", "c3", "--dry-run", "--base-url", base, "--levels", "2", *win)
    runs = {r["run"] for r in jl(raw) if r["n"] == 2}
    E.check(runs == {1, 2}, "รันขั้นเดิมซ้ำ → run 2 (capacity ยังใช้ run 1)")

    # error ทุกชนิด: 500 · สตรีมขาด · completion_tokens < 2
    bad = {"e1": "poison pill", "e2": "please cut me", "e3": "short", "e4": "normal text"}
    hd = E.tmp / "hidden_bad"
    make_hidden(hd, bad)
    raw2 = E.tmp / "bad" / "loadgen_raw.jsonl"
    E.run("ai/loadgen/loadgen.py", "--config", "c2", "--dry-run", "--base-url", base, "--hidden-dir", hd,
          "--out", raw2, "--levels", "4", *win)
    by = {}
    for r in jl(raw2):
        by.setdefault(r["item_id"], []).append(r)
    E.check(all(r["status"] == 500 and r["error"] == "http_500" for r in by["e1"]), "HTTP 500 → error http_500")
    E.check(all(r["status"] == 200 and r["stream_broken"] and r["error"] == "stream_broken" and r["t_first"]
                for r in by["e2"]), "สตรีมขาดก่อน [DONE] → stream_broken")
    E.check(all(r["completion_tokens"] == 1 and r["error"] == "completion_tokens<2" for r in by["e3"]),
            "completion_tokens < 2 → error")
    E.check(all(r["error"] is None for r in by["e4"]), "ข้อความปกติสำเร็จ")
    s2 = json.loads(raw2.with_name("summary.json").read_text())
    E.check(s2["c2"]["capacity"] == 0 and not s2["c2"]["levels"][0]["pass"], "error 75% → ไม่ผ่าน SLO")

    # กติกาหยุด: ช้ากว่า 15 token/s ทุกขั้น → หยุดหลัง 2 ขั้นติดกัน
    slow, _ = E.upstream(tokens=8, delay=0.1, ttft=0.02)
    px2 = E.proxy([slow], E.tmp / "slow.log")
    raw3 = E.tmp / "slow" / "loadgen_raw.jsonl"
    E.run("ai/loadgen/loadgen.py", "--config", "c1", "--dry-run", "--base-url", f"http://127.0.0.1:{px2}",
          "--out", raw3, "--levels", "1,2,4,8", *win)
    ns = sorted({r["n"] for r in jl(raw3)})
    s3 = json.loads(raw3.with_name("summary.json").read_text())
    E.check(ns == [1, 2] and s3["c1"]["capacity"] == 0,
            f"speed p5 < 15 ({s3['c1']['levels'][0]['speed_p5_tps']}) 2 ขั้นติดกัน → หยุด (รันแค่ {ns})")


def test_failover(E):
    print("[failover] failover.py", flush=True)
    import hidden_set as H
    texts = {f"f{k:02d}": f"failover message {k}" for k in range(8)}
    make_hidden(E.hw / "hidden_eval", texts)
    u1, _ = E.upstream(tokens=20, delay=0.05, ttft=0.02)
    u2, p2 = E.upstream(tokens=20, delay=0.05, ttft=0.02)
    log = E.tmp / "fo_access.log"
    px = E.proxy([u1, u2], log)
    base = f"http://127.0.0.1:{px}"
    raw = E.hw / "dryrun" / "serving" / "loadgen_raw.jsonl"
    E.run("ai/loadgen/failover.py", "--dry-run", "--base-url", base, expect=1)  # ยังไม่มี c3 และไม่ใส่ --n-users
    # ความจุ c3 = 8 → N_f = 4 (ใส่ผล c3 ปลอมที่ผ่านขั้น 8 เพื่อทดสอบสูตร)
    raw.parent.mkdir(parents=True, exist_ok=True)
    ls = time.time() - 100
    fake = []
    for k in range(40):
        t = ls + 10 + k
        fake.append({"tag": "hw-34b-cy2t4i", "config": "c3", "n": 8, "run": 1, "user": 0, "j": k, "item_id": "f00",
                     "level_start": H.iso(ls), "t_start": H.iso(t), "t_first": H.iso(t + 0.1), "t_end": H.iso(t + 1),
                     "status": 200, "request_id": "0" * 32, "x_upstream": "127.0.0.1:8001", "completion_tokens": 50,
                     "stream_broken": False, "error": None})
    raw.write_text("".join(json.dumps(r) + "\n" for r in fake))
    p = E.run("ai/loadgen/failover.py", "--dry-run", "--base-url", base, "--duration", 12, "--stop-at", 4,
              "--window", 3, "--stop-cmd", f"kill -9 {p2.pid}", "--stopped-upstream", f"127.0.0.1:{u2}")
    E.check("N_f = max(1, floor(8 × 0.5)) = 4" in p.stdout, "N_f = max(1, ⌊ความจุ c3 × 0.5⌋)")
    tl = json.loads(raw.with_name("failover_timeline.json").read_text())
    E.check(all(k in tl for k in ("tag", "t0_utc", "stop_utc", "restart_utc", "stopped_upstreams", "n_users")),
            "failover_timeline.json มีช่องครบ")
    d = (H.iso_ms(tl["stop_utc"]) - H.iso_ms(tl["t0_utc"])) / 1000
    E.check(abs(d - 4) < 0.5 and tl["stop_returncode"] == 0, f"หยุด upstream ที่วินาที {d:.2f} (ตั้งไว้ 4)")
    E.check(p2.poll() is not None, "upstream ตัวที่ 2 ถูกหยุดจริง")
    recs = [r for r in jl(raw) if r["config"] == "failover"]
    E.check(recs and all(r["n"] == 4 and r["level_start"] == tl["t0_utc"] for r in recs),
            "บรรทัด config = failover · n = N_f · level_start = t0")
    s = json.loads(raw.with_name("summary.json").read_text())
    fo = s["failover"]
    E.check(fo["errors_40_90"] == 0 and fo["requests_40_90"] > 0 and fo["pass"],
            f"หลังหยุดเกิน window ไม่มี error · errors={fo['errors_0_30']}/{fo['errors_30_40']}/{fo['errors_40_90']} "
            f"stream_broken={fo['stream_broken_0_30']}/{fo['stream_broken_30_40']}/{fo['stream_broken_40_90']}")
    E.check(fo["stream_broken_30_40"] >= 1 and fo["errors_0_30"] == 0,
            "สตรีมที่ค้างบน upstream ที่ถูกหยุด → stream_broken ในช่วง [30,40)")
    late = [r for r in recs if H.iso_ms(r["t_start"]) - H.iso_ms(tl["t0_utc"]) >= 7000]
    E.check(late and all(f":{u2}" not in (r["x_upstream"] or "").split(", ")[-1] for r in late),
            "หลังหยุด ทุกคำตอบมาจาก upstream ที่เหลือ")
    E.run("ai/loadgen/failover.py", "--dry-run", "--base-url", base, "--n-users", 2, expect=1)  # รันซ้ำต้องใส่ --rerun


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", choices=("eval", "load", "failover"))
    ap.add_argument("--serve-upstream", type=int)
    ap.add_argument("--serve-proxy", type=int)
    ap.add_argument("--tokens", type=int, default=20)
    ap.add_argument("--delay", type=float, default=0.01)
    ap.add_argument("--ttft", type=float, default=0.02)
    ap.add_argument("--upstreams")
    ap.add_argument("--log")
    ap.add_argument("--fail-timeout", type=float, default=30)
    a = ap.parse_args()
    if a.serve_upstream:
        return serve_upstream(a.serve_upstream, a.tokens, a.delay, a.ttft)
    if a.serve_proxy:
        return serve_proxy(a.serve_proxy, a.upstreams.split(","), a.log, a.fail_timeout)
    failures = []
    for name, fn in (("eval", test_eval), ("load", test_load), ("failover", test_failover)):
        if a.only in (None, name):
            E = Env()
            try:
                fn(E)
            finally:
                E.close()
            failures += E.failures
    print(f"\n{'ALL PASS' if not failures else 'FAILED: ' + str(len(failures))}")
    for f in failures:
        print("  - " + f)
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
