#!/usr/bin/env python3
"""C3 · ยิงโหลดแบบสตรีมเพื่อหาความจุของ c1 · c2 · c3 (รันบนเครื่องที่เช่า ช่วง phase = load)

protocol ของโจทย์กลาง (แทร็ก B) · ทุกคำขอผ่าน NGINX http://127.0.0.1:8080 เพื่อให้มี request_id ในล็อก
- ขั้นผู้ใช้พร้อมกัน N = 1, 2, 4, 8, 16, 32, 64, 128, 256, 512 · รันตามลำดับ
  หยุดเมื่อไม่ผ่าน SLO 2 ขั้นติดกัน หรือครบทุกขั้น
- ผู้ใช้จำลองแบบ closed-loop · think time 0 · ผู้ใช้ u ส่งครั้งที่ j ด้วยรายการ ORDER[(u + j) % len(ORDER)]
  (ORDER จาก nonce · ข้อความจาก hidden_eval/) · prompt ชุดเดียวกับระบบ (ai/prompt.md)
- คำขอ: stream true · temperature 0 · max_tokens 256 · stream_options.include_usage · model = โมเดลที่เทรน
- ต่อขั้น: warm-up 10 วินาที (ไม่นับ) + วัด 60 วินาที · ผู้ใช้หยุดส่งคำขอใหม่ที่วินาทีที่ 70
  แล้วรอคำขอที่ค้างจนจบ (คำขอที่เริ่มในช่วงวัดแต่จบหลังช่วงวัดยังนับ) · timeout 60 วินาทีถึง chunk สุดท้าย
- t_first = chunk แรกที่มีข้อความคำตอบ (ไม่นับ chunk เปิดที่ content ว่าง) · t_end = เมื่อได้ [DONE]
- error = HTTP ไม่ใช่ 200 · timeout · เชื่อมต่อไม่ได้ · สตรีมขาดก่อน [DONE] (stream_broken) · completion_tokens < 2
- SLO ของข้อนี้: p95 ttft_ms ≤ 2000 และ p5 speed_tps ≥ 15.0 และ error < 1% (คำนวณด้วย summarize.py)
- เขียน loadgen_raw.jsonl 1 บรรทัดต่อ 1 คำขอทันทีที่คำขอจบ (รวม warm-up และ error) ·
  request_id · x_upstream อ่านจาก header X-Request-Id · X-Upstream ที่ NGINX แนบมา (ไม่มี header = null)
- ขั้นเดิมของแบบเดิมรันซ้ำ = run 2, 3, … (hw_checker ใช้ run 1) · จบแล้วเขียน summary.json ใหม่ทั้งไฟล์

ใช้ (บนเครื่องที่เช่า · echo load > ~/hw/PHASE)
  bash ai/serve/cluster.sh start c1 && python3 ai/loadgen/loadgen.py --config c1
  python3 ai/loadgen/loadgen.py --config c2 --start-cluster          # เรียก cluster.sh start c2 ให้ก่อน
  python3 ai/loadgen/loadgen.py --config c3 --levels 64,128          # เฉพาะบางขั้น
  python3 ai/loadgen/loadgen.py --config c3 --dry-run --levels 1,2 --warmup 2 --measure 5
ต้องมี aiohttp (มากับ vllm)
"""
import argparse
import asyncio
import json
import math
import multiprocessing as mp
import os
import queue
import signal
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "eval"))
import hidden_set as H  # noqa: E402
import summarize as S  # noqa: E402

C = H.C
LEVELS = (1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
WARMUP_S, MEASURE_S = S.WARMUP_S, S.MEASURE_S
REQUEST_TIMEOUT_S = 60.0
FAILS_TO_STOP = 2
USERS_PER_PROC = 64
CLUSTER_SH = H.APP_DIR / "ai" / "serve" / "cluster.sh"
FIELDS = ("tag", "config", "n", "run", "user", "j", "item_id", "level_start", "t_start", "t_first", "t_end",
          "status", "request_id", "x_upstream", "completion_tokens", "stream_broken", "error", "ttft_ms", "speed_tps")


# ================================================================ worker process (asyncio + aiohttp)
async def _one(session, url, headers, body, rec):
    """ส่ง 1 คำขอ อ่านสตรีมจนจบ · ใส่ผลลง rec (เวลาเป็น epoch วินาที)"""
    import aiohttp
    rec.update(status=0, request_id=None, x_upstream=None, t_first=None, t_end=None,
               completion_tokens=None, stream_broken=False, error=None)
    got200 = False

    async def stream():
        nonlocal got200
        async with session.post(url, data=body, headers=headers) as resp:
            rec["status"] = resp.status
            rec["request_id"] = resp.headers.get("X-Request-Id")
            rec["x_upstream"] = resp.headers.get("X-Upstream")
            if resp.status != 200:
                await resp.read()
                rec["error"] = f"http_{resp.status}"
                rec["t_end"] = time.time()
                return
            got200 = True
            done = False
            async for line in resp.content:
                if not line.startswith(b"data:"):
                    continue
                data = line[5:].strip()
                if data == b"[DONE]":
                    rec["t_end"] = time.time()
                    done = True
                    break
                now = time.time()
                if rec["t_first"] is not None and b'"usage"' not in data and b'"error"' not in data:
                    continue  # หลัง chunk แรก ต้องการแค่ usage ท้ายสตรีม (ประหยัด CPU ตอน N สูง)
                try:
                    ev = json.loads(data)
                except ValueError:
                    rec["error"] = rec["error"] or "bad_chunk"
                    continue
                if ev.get("error"):
                    rec["error"] = rec["error"] or "stream_error"
                u = ev.get("usage")
                if u and u.get("completion_tokens") is not None:
                    rec["completion_tokens"] = u["completion_tokens"]
                if rec["t_first"] is None:
                    for ch in ev.get("choices") or ():
                        if (ch.get("delta") or {}).get("content"):
                            rec["t_first"] = now
                            break
            if not done:  # ปิดการเชื่อมต่อเรียบร้อยแต่ไม่มี [DONE]
                rec["stream_broken"] = True
                rec["error"] = "stream_broken"
                rec["t_end"] = time.time()

    t0 = rec["t_start"] = time.time()
    try:
        await asyncio.wait_for(stream(), REQUEST_TIMEOUT_S)
    except asyncio.TimeoutError:
        if time.time() - t0 >= REQUEST_TIMEOUT_S - 0.5:
            rec.update(status=0, error="timeout", t_end=None)
        else:  # timeout ของการเชื่อมต่อ (sock_connect) ไม่ใช่ 60 วินาทีของคำขอ
            rec.update(status=0, error="connect: timeout", t_end=time.time())
    except (aiohttp.ClientError, OSError) as e:
        if got200:  # ได้ 200 แล้วสตรีมขาดก่อน [DONE] (เช่น upstream ตาย · ClientPayloadError)
            rec.update(stream_broken=True, error="stream_broken", t_end=time.time())
        else:
            rec.update(status=0, error=f"connect: {type(e).__name__}: {e}"[:200], t_end=time.time())
    except Exception as e:  # noqa: BLE001  (บันทึกทุกความผิดพลาด ห้ามตัดทิ้ง)
        rec.update(error=f"client: {type(e).__name__}: {e}"[:200], t_end=rec["t_end"] or time.time())
    if rec["error"] is None:
        if rec["t_first"] is None:
            rec["error"] = "no_content"
        elif rec["completion_tokens"] is None:
            rec["error"] = "no_usage"
        elif rec["completion_tokens"] < 2:
            rec["error"] = "completion_tokens<2"
    return rec


async def _worker(wcfg, users, t_begin, t_stop, q):
    import aiohttp
    url = wcfg["base_url"].rstrip("/") + "/v1/chat/completions"
    headers = {"Authorization": f"Bearer {wcfg['key']}", "Content-Type": "application/json",
               "Accept": "text/event-stream"}
    order, bodies = wcfg["order"], wcfg["bodies"]
    conn = aiohttp.TCPConnector(limit=0, ttl_dns_cache=300)
    timeout = aiohttp.ClientTimeout(total=None, sock_connect=10)

    async def user_loop(session, u):
        await asyncio.sleep(max(0.0, t_begin - time.time()))
        j = 0
        while time.time() < t_stop:  # closed-loop · think time 0
            item = order[(u + j) % len(order)]
            rec = await _one(session, url, headers, bodies[item], {"user": u, "j": j, "item_id": item})
            q.put(rec)
            j += 1
            if rec["status"] == 0 and rec["error"].startswith("connect"):
                await asyncio.sleep(0.1)  # NGINX ไม่รับการเชื่อมต่อ: กันวนเร็วจนล้นไฟล์

    async with aiohttp.ClientSession(connector=conn, timeout=timeout, auto_decompress=False) as session:
        await asyncio.gather(*(user_loop(session, u) for u in users))


def worker_entry(wcfg, users, t_begin_val, active_s, go, q):
    try:
        try:
            import uvloop
            uvloop.install()
        except Exception:  # noqa: BLE001
            pass
        import aiohttp  # noqa: F401  (import ก่อนสัญญาณเริ่ม)
        q.put({"_ready": os.getpid()})
        go.wait()
        t_begin = t_begin_val.value
        asyncio.run(_worker(wcfg, users, t_begin, t_begin + active_s, q))
    except Exception as e:  # noqa: BLE001
        q.put({"_worker_error": f"{type(e).__name__}: {e}"})
    finally:
        q.put({"_worker_done": os.getpid()})


# ================================================================ master
def n_procs(n):
    cores = os.cpu_count() or 2
    return max(1, min(n, math.ceil(n / USERS_PER_PROC), max(1, cores // 2), 16))


def finalize(rec, config, n, run, level_start_iso):
    """epoch → ISO ms · ttft_ms/speed_tps คิดจากเวลาในไฟล์เหมือน summarize.py"""
    out = {"tag": H.TAG, "config": config, "n": n, "run": run, "level_start": level_start_iso}
    for k in ("user", "j", "item_id"):
        out[k] = rec[k]
    for k in ("t_start", "t_first", "t_end"):
        out[k] = H.iso(rec[k]) if rec.get(k) is not None else None
    for k in ("status", "request_id", "x_upstream", "completion_tokens", "stream_broken", "error"):
        out[k] = rec.get(k)
    out["ttft_ms"] = out["speed_tps"] = None
    if not S.is_error(out):
        out["ttft_ms"] = S.ttft_ms(out)
        out["speed_tps"] = round(float(S.speed_frac(out)), 3)
    return {k: out[k] for k in FIELDS}


class Runner:
    """ถือ API key · body ต่อรายการ · ไฟล์ผล · เลข run ของแต่ละ (config, n)"""

    def __init__(self, base_url, key, model, order, texts, raw_path, logprobs=False):
        system_prompt = C.load_system_prompt()
        self.wcfg = {"base_url": base_url, "key": key, "order": order,
                     "bodies": {i: json.dumps(H.chat_body(model, system_prompt, texts[i], logprobs)).encode()
                                for i in order}}
        self.raw_path = Path(raw_path)
        self.raw_path.parent.mkdir(parents=True, exist_ok=True)
        self.runs = {}
        for r in S.read_raw(self.raw_path):
            k = (r.get("config"), r.get("n"))
            self.runs[k] = max(self.runs.get(k, 0), r.get("run") or 0)

    def next_run(self, config, n):
        return self.runs.get((config, n), 0) + 1

    def run_level(self, config, n, active_s, on_start=None, progress_every=10.0):
        """N ผู้ใช้ส่งคำขอใหม่ใน [level_start, level_start + active_s) แล้วรอคำขอค้างจนจบ · คืนรายการบรรทัด"""
        run = self.next_run(config, n)
        self.runs[(config, n)] = run
        procs = n_procs(n)
        ctx = mp.get_context("spawn")
        q, go, t_begin = ctx.Queue(), ctx.Event(), ctx.Value("d", 0.0)
        shares = [list(range(i, n, procs)) for i in range(procs)]
        ws = [ctx.Process(target=worker_entry, args=(self.wcfg, shares[i], t_begin, active_s, go, q), daemon=True)
              for i in range(procs)]
        for w in ws:
            w.start()
        ready = 0
        while ready < procs:
            m = q.get(timeout=120)
            if "_ready" in m:
                ready += 1
            elif "_worker_error" in m:
                raise SystemExit(f"worker เริ่มไม่ได้: {m['_worker_error']}")
        level_start = time.time() + 0.5
        t_begin.value = level_start
        ls_iso = H.iso(level_start)
        go.set()
        if on_start:
            on_start(level_start)
        print(f"-- {config} N={n} run={run} · {procs} process · level_start {ls_iso}", flush=True)

        rows, done, errs = [], 0, 0
        deadline = level_start + active_s + REQUEST_TIMEOUT_S + 30
        next_tick = time.time() + progress_every
        with open(self.raw_path, "a", encoding="utf-8") as out:
            while done < procs:
                try:
                    m = q.get(timeout=0.5)
                except queue.Empty:
                    m = None
                now = time.time()
                if now >= next_tick:
                    next_tick += progress_every
                    print(f"   t={now - level_start:5.1f}s requests={len(rows)} errors={errs}", flush=True)
                if m is None:
                    if now > deadline:
                        print("   WARN: worker ไม่จบตามเวลา · หยุด worker", flush=True)
                        break
                    continue
                if "_worker_done" in m:
                    done += 1
                    continue
                if "_worker_error" in m:
                    print(f"   WARN worker: {m['_worker_error']}", flush=True)
                    continue
                if "_ready" in m:
                    continue
                row = finalize(m, config, n, run, ls_iso)
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
                out.flush()
                rows.append(row)
                errs += row["error"] is not None
        for w in ws:
            w.join(timeout=5)
            if w.is_alive():
                w.terminate()
        return rows


def start_cluster(config, key):
    env = dict(os.environ, AI_API_KEY=key)
    print(f"cluster.sh start {config} …", flush=True)
    subprocess.run(["bash", str(CLUSTER_SH), "start", config], env=env, check=True)


def common_args(ap):
    ap.add_argument("--base-url", default=H.DEFAULT_BASE_URL, help="NGINX :8080 (ห้ามชี้ upstream 8001/8002)")
    ap.add_argument("--hidden-dir", default=str(H.HIDDEN_DIR))
    ap.add_argument("--key-file", default=None, help="ไฟล์ API key บรรทัดเดียว (ถ้าไม่ตั้ง AI_API_KEY)")
    ap.add_argument("--model", default="trained", help="trained (เลือก trained/triage ที่ server มี) · baseline · หรือชื่อตรง")
    ap.add_argument("--out", default=None, help="ค่าเริ่มต้น ~/hw/results/serving/loadgen_raw.jsonl")
    ap.add_argument("--logprobs", action="store_true", help="ขอ logprobs เหมือน Dispatcher (protocol ไม่บังคับ)")
    ap.add_argument("--dry-run", action="store_true", help="เขียนลง ~/hw/dryrun/serving/")
    ap.add_argument("--no-verify", action="store_true", help="ไม่ตรวจ sha256 ของ hidden_eval")


def setup(a):
    """ตรวจทุกอย่างก่อนส่งคำขอแรก · คืน (Runner, model)"""
    a.out = Path(a.out or C.HW_DIR / ("dryrun" if a.dry_run else "results") / "serving" / "loadgen_raw.jsonl").expanduser()
    H.check_base_url(a.base_url)
    order, texts, _ = H.load_hidden(a.hidden_dir, verify=not a.no_verify)
    key = H.api_key(a.key_file)
    return order, texts, key


def resolve(a, key):
    served, ups = H.served_models(a.base_url, key)
    model = H.resolve_model(a.model, served)
    print(f"models via NGINX (upstream {ups}): {served} → ใช้ {model}", flush=True)
    return model


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", required=True, choices=("c1", "c2", "c3"))
    ap.add_argument("--levels", default=",".join(map(str, LEVELS)))
    ap.add_argument("--start-cluster", action="store_true", help="เรียก ai/serve/cluster.sh start <config> ก่อน")
    ap.add_argument("--warmup", type=float, default=WARMUP_S, help=argparse.SUPPRESS)
    ap.add_argument("--measure", type=float, default=MEASURE_S, help=argparse.SUPPRESS)
    ap.add_argument("--gap", type=float, default=5.0, help="พักระหว่างขั้น (วินาที)")
    common_args(ap)
    a = ap.parse_args()
    levels = [int(x) for x in a.levels.split(",") if x.strip()]
    if (a.warmup, a.measure) != (WARMUP_S, MEASURE_S) and not a.dry_run:
        ap.error("--warmup/--measure เปลี่ยนได้เฉพาะ --dry-run (protocol ตายตัว 10 + 60 วินาที)")
    order, texts, key = setup(a)
    if a.start_cluster:
        start_cluster(a.config, key)
    model = resolve(a, key)
    runner = Runner(a.base_url, key, model, order, texts, a.out, a.logprobs)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    print(f"== {a.config} · model={model} · levels {levels} · warm-up {a.warmup:g}s + วัด {a.measure:g}s · "
          f"SLO ttft p95 ≤ {S.TTFT_MAX_MS} ms · speed p5 ≥ {float(S.SPEED_MIN)} tok/s · error < 1% → {a.out}",
          flush=True)
    fails = 0
    for i, n in enumerate(levels):
        rows = runner.run_level(a.config, n, a.warmup + a.measure)
        lv = S.level_stats(rows, a.warmup, a.measure) if rows else None
        if lv is None:
            print(f"   N={n}: ไม่มีคำขอ", flush=True)
            fails += 1
        else:
            print("   " + S.level_line(lv), flush=True)
            fails = 0 if lv["pass"] else fails + 1
        summary_path = a.out.with_name("summary.json")
        S.write_json(summary_path, S.build_summary(a.out, a.out.with_name("failover_timeline.json"),
                                                   a.warmup, a.measure))
        if fails >= FAILS_TO_STOP:
            print(f"ไม่ผ่าน SLO {FAILS_TO_STOP} ขั้นติดกัน · หยุดที่ N={n}", flush=True)
            break
        if i + 1 < len(levels):
            time.sleep(a.gap)
    s = S.build_summary(a.out, a.out.with_name("failover_timeline.json"), a.warmup, a.measure)
    S.print_summary(s)
    print(f"\n{a.config} capacity = {s[a.config]['capacity']} · wrote {a.out} · {a.out.with_name('summary.json')}")


if __name__ == "__main__":
    main()
