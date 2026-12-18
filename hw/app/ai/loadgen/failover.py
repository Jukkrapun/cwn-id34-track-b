#!/usr/bin/env python3
"""C4 · ทดสอบ Failover ของระบบแบบที่ 3 (รันบนเครื่องที่เช่า ช่วง phase = failover · หลังวัดความจุ c3)

- ผู้ใช้ N_f = max(1, ⌊ความจุของ c3 × 0.5⌋) · ความจุคิดจาก loadgen_raw.jsonl (run 1) หรือ --n-users
- ยิงแบบเดียวกับ loadgen.py (closed-loop · stream · ORDER[(u + j) % len]) ผ่าน NGINX :8080
  90 วินาที ไม่มี warm-up · วินาทีที่ 0 = เวลาเริ่มยิง · บรรทัดใน loadgen_raw.jsonl มี config = failover
- วินาทีที่ 30 หยุด process ทั้งหมดของกลุ่ม GPU 1 (พอร์ต 8002) ด้วย `ai/serve/cluster.sh kill-gpu1`
  และไม่เปิดกลับจนครบ 90 วินาที (--restart-cmd ถ้าต้องการเปิดกลับหลังจบ)
- นับ error และ stream_broken ตามช่วง t_start [0,30) · [30,40) · [40,90) (summarize.py) · ผ่านเมื่อ error ของ [40,90) = 0
- failover_timeline.json: tag · t0_utc · stop_utc · restart_utc · stopped_upstreams · n_users (+ ผลต่อช่วงและต่อวินาที)
  เขียนตั้งแต่เริ่มยิงและอัปเดตเมื่อหยุด upstream · จบแล้วเขียน summary.json ใหม่

ใช้ (echo failover > ~/hw/PHASE · c3 เปิดอยู่)
  python3 ai/loadgen/failover.py
  python3 ai/loadgen/failover.py --n-users 32 --restart-cmd "bash ai/serve/cluster.sh start c3"
"""
import argparse
import json
import math
import shlex
import subprocess
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import loadgen as L  # noqa: E402
import summarize as S  # noqa: E402

H = L.H
DURATION_S, STOP_AT_S, WINDOW_S = 90, 30, 10
STOPPED = ["127.0.0.1:8002"]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--n-users", type=int, default=None, help="ค่าเริ่มต้น max(1, floor(ความจุ c3 × 0.5))")
    ap.add_argument("--stop-cmd", default=f"bash {shlex.quote(str(L.CLUSTER_SH))} kill-gpu1",
                    help="คำสั่งหยุดกลุ่ม GPU 1 ทั้งหมด (พอร์ต 8002)")
    ap.add_argument("--stopped-upstream", action="append", default=None, help="ที่อยู่ที่ถูกหยุด (ซ้ำได้)")
    ap.add_argument("--restart-cmd", default=None, help="คำสั่งเปิดกลับ รันหลังครบ 90 วินาที (ไม่ใส่ = ไม่เปิดกลับ)")
    ap.add_argument("--rerun", action="store_true", help="ยอมรันซ้ำ (บันทึกเป็น run ถัดไป · hw_checker ใช้ run แรก)")
    ap.add_argument("--duration", type=float, default=DURATION_S, help=argparse.SUPPRESS)
    ap.add_argument("--stop-at", type=float, default=STOP_AT_S, help=argparse.SUPPRESS)
    ap.add_argument("--window", type=float, default=WINDOW_S, help=argparse.SUPPRESS)
    L.common_args(ap)
    a = ap.parse_args()
    if (a.duration, a.stop_at, a.window) != (DURATION_S, STOP_AT_S, WINDOW_S) and not a.dry_run:
        ap.error("--duration/--stop-at/--window เปลี่ยนได้เฉพาะ --dry-run (protocol ตายตัว 90 / 30 วินาที)")
    stopped = a.stopped_upstream or STOPPED
    order, texts, key = L.setup(a)
    timeline_path = a.out.with_name("failover_timeline.json")
    summary_path = a.out.with_name("summary.json")

    recs = S.read_raw(a.out)
    if any(r.get("config") == "failover" for r in recs) and not a.rerun:
        raise SystemExit("มีผล failover ใน loadgen_raw.jsonl แล้ว · hw_checker ใช้รอบแรก · ใส่ --rerun ถ้าจะรันซ้ำจริง")
    if a.n_users is None:
        c3 = S.config_summary(recs, "c3")
        if not c3["levels"]:
            raise SystemExit("ยังไม่มีผล c3 ใน loadgen_raw.jsonl · รัน loadgen.py --config c3 ก่อน หรือใส่ --n-users")
        cap = c3["capacity"]
        a.n_users = max(1, math.floor(cap * 0.5))
        print(f"ความจุ c3 = {cap} → N_f = max(1, floor({cap} × 0.5)) = {a.n_users}", flush=True)
    model = L.resolve(a, key)
    runner = L.Runner(a.base_url, key, model, order, texts, a.out, a.logprobs)

    prev = json.loads(timeline_path.read_text(encoding="utf-8")) if timeline_path.exists() else None
    tl = {"tag": H.TAG, "t0_utc": None, "stop_utc": None, "restart_utc": None, "stopped_upstreams": stopped,
          "n_users": a.n_users, "run": runner.next_run("failover", a.n_users), "model": model,
          "protocol": {"duration_s": a.duration, "stop_at_s": a.stop_at, "recover_window_s": a.window},
          "stop_cmd": a.stop_cmd, "stop_returncode": None, "stop_done_utc": None, "restart_cmd": a.restart_cmd}
    lock = threading.Lock()

    def save():
        with lock:
            if prev and prev.get("t0_utc") and a.rerun:  # รอบแรกอยู่ด้านบนเสมอ รอบซ้ำต่อท้าย
                out = dict(prev)
                out["reruns"] = [x for x in prev.get("reruns", []) if x.get("run") != tl["run"]] + [tl]
            else:
                out = tl
            S.write_json(timeline_path, out)

    def stop_upstream():
        tl["stop_utc"] = H.iso(time.time())
        print(f"   [{a.stop_at:g}s] หยุด {stopped}: {a.stop_cmd}", flush=True)
        save()
        try:
            p = subprocess.run(a.stop_cmd, shell=True, timeout=30, capture_output=True, text=True)
            tl["stop_returncode"] = p.returncode
            if p.returncode:
                print(f"   WARN stop-cmd rc={p.returncode}: {(p.stderr or p.stdout).strip()[:300]}", flush=True)
        except subprocess.TimeoutExpired:
            tl["stop_returncode"] = "timeout"
        tl["stop_done_utc"] = H.iso(time.time())
        save()

    timer = {}

    def on_start(t0):
        tl["t0_utc"] = H.iso(t0)
        save()
        delay = max(0.0, t0 + a.stop_at - time.time())
        timer["t"] = threading.Timer(delay, stop_upstream)
        timer["t"].start()

    print(f"== failover · N_f={a.n_users} · {a.duration:g}s · หยุด {stopped} ที่วินาทีที่ {a.stop_at:g} · model={model}",
          flush=True)
    rows = runner.run_level("failover", a.n_users, a.duration, on_start=on_start)
    if "t" in timer:
        timer["t"].join()
    if a.restart_cmd:
        t0 = H.iso_ms(tl["t0_utc"]) / 1000
        time.sleep(max(0.0, t0 + a.duration - time.time()))
        tl["restart_utc"] = H.iso(time.time())
        print(f"   เปิดกลับ: {a.restart_cmd}", flush=True)
        subprocess.run(a.restart_cmd, shell=True)

    # ผลต่อช่วงและต่อวินาที (ข้อมูลประกอบ · ค่าที่ตรวจอยู่ใน summary.json)
    fo = S.failover_summary(rows, tl)
    tl["result"] = {k: v for k, v in (fo or {}).items() if k not in ("n_users", "run")}
    t0 = H.iso_ms(tl["t0_utc"])
    per = {}
    for r in rows:
        sec = (H.iso_ms(r["t_start"]) - t0) // 1000
        b = per.setdefault(sec, {"second": sec, "started": 0, "errors": 0, "stream_broken": 0, "x_upstream": {}})
        b["started"] += 1
        b["errors"] += S.is_error(r)
        b["stream_broken"] += bool(r["stream_broken"])
        u = r["x_upstream"] or "none"
        b["x_upstream"][u] = b["x_upstream"].get(u, 0) + 1
    tl["per_second"] = [per[k] for k in sorted(per)]
    save()

    S.write_json(summary_path, S.build_summary(a.out, timeline_path))
    s = json.loads(summary_path.read_text(encoding="utf-8"))
    S.print_summary(s)
    print(f"wrote {timeline_path} · {summary_path}")


if __name__ == "__main__":
    main()
