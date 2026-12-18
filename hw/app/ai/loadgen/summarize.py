#!/usr/bin/env python3
"""C3/C4 · คำนวณ summary.json จาก loadgen_raw.jsonl (+ failover_timeline.json) ตามนิยามของ hw_checker

- คำขอที่นับของ 1 ขั้น = t_start ใน [level_start + 10 s, level_start + 70 s) · เริ่มในช่วงแต่จบหลังช่วงยังนับ
- error = ช่อง error ไม่เป็น null (loadgen ตั้งเมื่อ HTTP ไม่ใช่ 200 · timeout · เชื่อมต่อไม่ได้ · สตรีมขาดก่อน [DONE]
  · completion_tokens < 2) · ตรวจซ้ำจาก status · stream_broken · completion_tokens ด้วย
- ttft_ms = t_first − t_start · speed_tps = (completion_tokens − 1) ÷ max(t_end − t_first, 0.001 s)
  คิดจากเวลาในไฟล์ (มิลลิวินาที) เหมือน hw_checker · เทียบ SLO ด้วยจำนวนเต็ม/เศษส่วน ไม่ใช้ทศนิยมลอย
- percentile แบบ nearest-rank บนคำขอที่นับและสำเร็จ: xs[ceil(q × len) − 1]
- throughput_rps = สำเร็จ ÷ 60 · tokens_per_s = ผลรวม completion_tokens ที่สำเร็จ ÷ 60
- ความจุ = N สูงสุดที่ผ่าน SLO (ใช้รอบ run = 1) · ไม่มีขั้นผ่าน = 0
- failover: error และ stream_broken ตามช่วง t_start [0,30) · [30,40) · [40,90) วินาที
  (เริ่มก่อนวินาทีที่หยุด upstream แต่ยังไม่จบตอนหยุด → ช่วง [30,40)) · ผ่านเมื่อ error ของ [40,90) = 0

ใช้
  python3 ai/loadgen/summarize.py                    # ~/hw/results/serving/{loadgen_raw.jsonl,failover_timeline.json} → summary.json
  python3 ai/loadgen/summarize.py --raw x.jsonl --out y.json --print
"""
import argparse
import gzip
import json
import os
import sys
from fractions import Fraction
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "eval"))
import hidden_set as H  # noqa: E402

SERVING_DIR = H.C.HW_DIR / "results" / "serving"
SLO = {"ttft_p95_ms_max": 2000, "speed_p5_tps_min": 15.0, "error_rate_pct_max_exclusive": 1.0}
SPEED_MIN = Fraction(15)          # 15.0 token/s
TTFT_MAX_MS = 2000
WARMUP_S, MEASURE_S = 10, 60
CONFIGS = ("c1", "c2", "c3")


def read_raw(path):
    path = Path(path)
    if not path.exists() and Path(str(path) + ".gz").exists():
        path = Path(str(path) + ".gz")
    if not path.exists():
        return []
    opener = gzip.open if path.suffix == ".gz" else open
    recs = []
    with opener(path, "rt", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                try:
                    recs.append(json.loads(line))
                except ValueError:  # บรรทัดสุดท้ายที่เขียนไม่จบตอน process ถูกฆ่า
                    continue
    return recs


# ---------------------------------------------------------------- ต่อคำขอ
def is_error(r):
    ct = r.get("completion_tokens")
    return (r.get("error") is not None or r.get("status") != 200 or bool(r.get("stream_broken"))
            or ct is None or ct < 2 or r.get("t_first") is None or r.get("t_end") is None)


def ttft_ms(r):
    return H.iso_ms(r["t_first"]) - H.iso_ms(r["t_start"])


def speed_frac(r):
    """token/s เป็นเศษส่วนแท้ · (ct − 1) × 1000 ÷ max(ms, 1)"""
    dt = max(H.iso_ms(r["t_end"]) - H.iso_ms(r["t_first"]), 1)
    return Fraction((r["completion_tokens"] - 1) * 1000, dt)


def nearest_rank(xs, pct):
    """xs เรียงแล้ว · pct เป็นจำนวนเต็ม (95 · 5) · ceil(pct × n ÷ 100) − 1 ด้วยจำนวนเต็ม"""
    if not xs:
        return None
    k = -(-pct * len(xs) // 100)
    return xs[max(k, 1) - 1]


def rnd(x, nd=3):
    return None if x is None else round(float(x), nd)


# ---------------------------------------------------------------- ต่อขั้น
def level_stats(recs, warmup_s=WARMUP_S, measure_s=MEASURE_S):
    """recs = คำขอทั้งหมดของ (config, n, run) เดียว"""
    ls = H.iso_ms(recs[0]["level_start"])
    lo, hi = ls + warmup_s * 1000, ls + (warmup_s + measure_s) * 1000
    counted = [r for r in recs if lo <= H.iso_ms(r["t_start"]) < hi]
    ok = [r for r in counted if not is_error(r)]
    errors = len(counted) - len(ok)
    ttfts = sorted(ttft_ms(r) for r in ok)
    speeds = sorted(speed_frac(r) for r in ok)
    p95, p5 = nearest_rank(ttfts, 95), nearest_rank(speeds, 5)
    passed = bool(counted) and bool(ok) and p95 <= TTFT_MAX_MS and p5 >= SPEED_MIN and errors * 100 < len(counted)
    return {
        "n": recs[0]["n"], "run": recs[0]["run"], "level_start": recs[0]["level_start"],
        "requests": len(counted), "ok": len(ok), "errors": errors,
        "error_rate_pct": rnd(100 * errors / len(counted)) if counted else None,
        "throughput_rps": rnd(len(ok) / measure_s, 4),
        "ttft_p95_ms": p95, "speed_p5_tps": rnd(p5, 3),
        "tokens_per_s": rnd(sum(r["completion_tokens"] for r in ok) / measure_s, 3),
        "pass": passed,
        "sent_total": len(recs),
        "x_upstream": dict(sorted(_count(r.get("x_upstream") for r in counted).items(), key=lambda kv: str(kv[0]))),
    }


def _count(xs):
    out = {}
    for x in xs:
        out[x] = out.get(x, 0) + 1
    return out


def group(recs, config):
    g = {}
    for r in recs:
        if r.get("config") == config:
            g.setdefault((r["n"], r["run"]), []).append(r)
    return g


def config_summary(recs, config, warmup_s=WARMUP_S, measure_s=MEASURE_S):
    levels = [level_stats(rs, warmup_s, measure_s) for _, rs in sorted(group(recs, config).items())]
    first = [lv for lv in levels if lv["run"] == 1]
    cap = max([lv["n"] for lv in first if lv["pass"]], default=0)
    return {"capacity": cap, "levels": levels}


# ---------------------------------------------------------------- failover
def failover_summary(recs, timeline):
    g = group(recs, "failover")
    if not g:
        return None
    run = min(r for _, r in g)
    rs = [r for (n, rr), xs in g.items() if rr == run for r in xs]
    t0 = H.iso_ms(rs[0]["level_start"])
    proto = (timeline or {}).get("protocol") or {}
    stop_at = proto.get("stop_at_s", 30)
    win = proto.get("recover_window_s", 10)
    dur = proto.get("duration_s", 90)
    stop_ms = H.iso_ms(timeline["stop_utc"]) if timeline and timeline.get("stop_utc") else t0 + stop_at * 1000
    b1, b2 = t0 + stop_at * 1000, t0 + (stop_at + win) * 1000
    names = {"0_30": "0_30", "30_40": "30_40", "40_90": "40_90"}
    err = {k: 0 for k in names}
    brk = {k: 0 for k in names}
    req = {k: 0 for k in names}
    for r in rs:
        ts, te = H.iso_ms(r["t_start"]), H.iso_ms(r.get("t_end"))
        if ts < b1:
            k = "0_30" if (te is not None and te <= stop_ms) else "30_40"
        elif ts < b2:
            k = "30_40"
        elif ts < t0 + dur * 1000:
            k = "40_90"
        else:
            continue
        req[k] += 1
        err[k] += is_error(r)
        brk[k] += bool(r.get("stream_broken"))
    out = {"n_users": rs[0]["n"], "run": run}
    out.update({f"requests_{k}": v for k, v in req.items()})
    out.update({f"errors_{k}": v for k, v in err.items()})
    out.update({f"stream_broken_{k}": v for k, v in brk.items()})
    out["pass"] = err["40_90"] == 0 and req["40_90"] > 0
    return out


# ---------------------------------------------------------------- ทั้งไฟล์
def build_summary(raw_path, timeline_path=None, warmup_s=WARMUP_S, measure_s=MEASURE_S):
    recs = read_raw(raw_path)
    timeline = None
    if timeline_path and Path(timeline_path).exists():
        timeline = json.loads(Path(timeline_path).read_text(encoding="utf-8"))
    s = {"tag": H.TAG, "slo": SLO,
         "definition": "นับ t_start ใน [level_start+10s, level_start+70s) · nearest-rank · ความจุใช้ run 1"}
    for c in CONFIGS:
        s[c] = config_summary(recs, c, warmup_s, measure_s)
    fo = failover_summary(recs, timeline)
    if fo is not None:
        s["failover"] = fo
    return s


def write_json(path, obj):
    path = Path(path)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def level_line(lv):
    p95 = "-" if lv["ttft_p95_ms"] is None else lv["ttft_p95_ms"]
    p5 = "-" if lv["speed_p5_tps"] is None else f"{lv['speed_p5_tps']:.1f}"
    er = "-" if lv["error_rate_pct"] is None else f"{lv['error_rate_pct']:.2f}"
    return (f"| {lv['n']} | {lv['run']} | {lv['requests']} | {er} | {p95} | {p5} | "
            f"{lv['throughput_rps']:.2f} | {lv['tokens_per_s']:.1f} | {'PASS' if lv['pass'] else 'FAIL'} |")


def print_summary(s):
    for c in CONFIGS:
        if not s[c]["levels"]:
            continue
        print(f"\n{c} · capacity = {s[c]['capacity']}")
        print("| N | run | requests | error % | TTFT p95 ms | speed p5 tok/s | req/s | tok/s | SLO |")
        print("|---:|---:|---:|---:|---:|---:|---:|---:|---|")
        for lv in s[c]["levels"]:
            print(level_line(lv))
    fo = s.get("failover")
    if fo:
        print(f"\nfailover · N_f = {fo['n_users']} · errors 0-30/30-40/40-90 = "
              f"{fo['errors_0_30']}/{fo['errors_30_40']}/{fo['errors_40_90']} · stream_broken = "
              f"{fo['stream_broken_0_30']}/{fo['stream_broken_30_40']}/{fo['stream_broken_40_90']} · "
              f"{'PASS' if fo['pass'] else 'FAIL'}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw", default=str(SERVING_DIR / "loadgen_raw.jsonl"))
    ap.add_argument("--timeline", default=None, help="ค่าเริ่มต้น failover_timeline.json ข้าง --raw")
    ap.add_argument("--out", default=None, help="ค่าเริ่มต้น summary.json ข้าง --raw")
    ap.add_argument("--warmup", type=float, default=WARMUP_S, help=argparse.SUPPRESS)
    ap.add_argument("--measure", type=float, default=MEASURE_S, help=argparse.SUPPRESS)
    ap.add_argument("--print", action="store_true", help="พิมพ์ตารางด้วย")
    a = ap.parse_args()
    raw = Path(a.raw).expanduser()
    timeline = Path(a.timeline).expanduser() if a.timeline else raw.with_name("failover_timeline.json")
    out = Path(a.out).expanduser() if a.out else raw.with_name("summary.json")
    s = build_summary(raw, timeline, a.warmup, a.measure)
    write_json(out, s)
    if a.print:
        print_summary(s)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
