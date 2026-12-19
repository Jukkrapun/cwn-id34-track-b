#!/usr/bin/env python3
"""Live Training Dashboard · จับภาพ timelapse ทุก 20 วินาที (Playwright · รันบนเครื่องเรา)

ทุกรอบ (ตั้งเวลาเป็นจังหวะ 20 วินาทีคงที่ ไม่สะสมเวลาคลาด):
1. หน้า Instances ของ Vast.ai (storage state ของตัวเอง · เก็บนอก repository) → reload → ฉีด blur.js
   (CSS + MutationObserver) → ตรวจว่าไม่มีอีเมล ยอดเงิน API key ที่ยังไม่ถูกเบลอ → จึงจับภาพ
   ลง dashboard/runtime/vast_latest.jpg · ตรวจไม่ผ่าน = ไม่บันทึกภาพนั้น (ช่อง 1 ใช้ภาพก่อนหน้า)
2. หน้า dashboard (serve.py) 1280 × 720 → dashRefresh() ให้ข้อมูลและภาพ Vast ใหม่ → จับ JPEG quality 70
   ชื่อ <phase>_0001.jpg, … เฉพาะช่วง phase ที่กำหนด (ค่าเริ่มต้น train และ eval · อ่าน phase จาก ~/hw/PHASE ผ่าน agent)
3. คัดลอกภาพขึ้นเครื่องที่เช่าทันทีด้วย scp ไปที่ evidence/evidence/live/timelapse/frames/
   (ทำในเธรดแยก · เตือนเมื่อถึงช้ากว่า 60 วินาทีหลังเวลาในภาพ)

ติดตั้ง (เครื่องเรา): pip install playwright && python3 -m playwright install chromium
ใช้
  python3 dashboard/capture.py --storage-state ~/secrets/vast-state.json \\
      --remote root@<host> --ssh-port <port>
  python3 dashboard/capture.py --once --no-vast --no-upload --frames-dir /tmp/frames   # ทดลอง 1 ภาพ
"""
import argparse
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
RUNTIME = HERE / "runtime"
BLUR_JS = (HERE / "blur.js").read_text(encoding="utf-8").strip().rstrip(";")  # นิพจน์ IIFE สำหรับ evaluate
FRAME_CAP_KB = 150
MAX_FRAMES_PER_PHASE = 180  # ช่วงละไม่เกิน 60 นาที


def utc_iso(t=None):
    t = time.time() if t is None else t
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t)) + f".{int((t % 1) * 1000):03d}Z"


def log(msg):
    print(f"{utc_iso()[11:19]} {msg}", flush=True)


def repo_root():
    for d in [HERE, *HERE.parents]:
        if (d / ".git").exists():
            return d
    return HERE.parents[1]  # hw/ ของ repository ที่ส่ง


def check_storage_state(path):
    """storage state ล็อกอิน Vast.ai ต้องอยู่นอก repository (ห้าม commit · ห้ามขึ้นเครื่องที่เช่า)"""
    p = Path(path).expanduser().resolve()
    if not p.exists():
        raise SystemExit(f"ไม่พบ storage state {p}")
    root = repo_root().resolve()
    if p == root or root in p.parents:
        raise SystemExit(f"storage state {p} อยู่ใน repository {root} · ย้ายออกไปไว้นอก repository ก่อน")
    return str(p)


def next_index(frames_dir, phase):
    nums = [int(m.group(1)) for f in frames_dir.glob(f"{phase}_*.jpg")
            if (m := re.fullmatch(rf"{re.escape(phase)}_(\d{{4}})\.jpg", f.name))]
    return max(nums, default=0) + 1


class Uploader:
    """scp ทีละภาพในเธรดแยก เพื่อไม่ให้จังหวะ 20 วินาทีเลื่อน"""

    def __init__(self, a):
        self.a = a
        self.lock = threading.Lock()
        base = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"]
        if a.ssh_key:
            base += ["-i", str(Path(a.ssh_key).expanduser())]
        self.ssh = ["ssh", "-p", str(a.ssh_port), *base, a.remote]
        self.scp = ["scp", "-q", "-P", str(a.ssh_port), *base]

    def prepare(self):
        subprocess.run([*self.ssh, "mkdir", "-p", self.a.remote_dir], check=True, timeout=30)

    def send(self, path, shot_t):
        def run():
            with self.lock:
                try:
                    subprocess.run([*self.scp, str(path), f"{self.a.remote}:{self.a.remote_dir.rstrip('/')}/"],
                                   check=True, timeout=55, capture_output=True)
                    lag = time.time() - shot_t
                    log(f"   ↑ {path.name} ถึงเครื่องเช่าใน {lag:.1f}s" + ("  ⚠ เกิน 60 s (ไม่อยู่ในโซ่)" if lag > 60 else ""))
                except (subprocess.SubprocessError, OSError) as e:
                    log(f"   ⚠ ส่ง {path.name} ไม่สำเร็จ: {type(e).__name__}")
        threading.Thread(target=run, daemon=True).start()


def capture_vast(page, a):
    """reload → เบลอ → ตรวจ → จับภาพ · คืน True เมื่อบันทึกภาพใหม่"""
    try:
        page.reload(wait_until="domcontentloaded", timeout=8000)  # keep the 20 s cadence (K15 ±5 s)
        try:
            page.wait_for_load_state("networkidle", timeout=3000)
        except Exception:  # noqa: BLE001  (หน้า SPA มี polling ตลอด)
            pass
        page.wait_for_timeout(a.vast_settle_ms)
        if re.search(r"login|signin|sign-in", page.url, re.I):
            log("   ⚠ Vast.ai พาไปหน้า login · storage state หมดอายุ")
            return False
        page.add_style_tag(content=".hw-blur{filter:blur(9px)!important}")
        page.evaluate(BLUR_JS)                       # มีจาก init script แล้ว · ฉีดซ้ำกันพลาด
        blurred = page.evaluate("window.__hwBlur.scan(document.body), window.__hwBlur.count()")
        page.wait_for_timeout(300)                   # ให้ filter มีผลก่อนตรวจ
        leaks = page.evaluate("window.__hwBlur.verify()")
        if leaks:
            log(f"   ⚠ ยังมีจุดไม่ถูกเบลอ {len(leaks)} จุด ({leaks[:3]}) · ไม่บันทึกภาพ Vast รอบนี้")
            return False
        RUNTIME.mkdir(parents=True, exist_ok=True)
        tmp = RUNTIME / "vast_latest.tmp.jpg"
        page.screenshot(path=str(tmp), type="jpeg", quality=a.quality)
        os.replace(tmp, RUNTIME / "vast_latest.jpg")
        meta = {"captured_utc": utc_iso(), "blurred": blurred, "url": a.vast_url}
        (RUNTIME / "vast_latest.json").write_text(json.dumps(meta), encoding="utf-8")
        return True
    except Exception as e:  # noqa: BLE001  (ภาพ Vast ล้ม ไม่ทำให้ timelapse หยุด)
        log(f"   ⚠ จับหน้า Vast ไม่ได้: {type(e).__name__}: {str(e)[:120]}")
        return False


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dashboard-url", default="http://127.0.0.1:8770/")
    ap.add_argument("--storage-state", help="storage state ของ Playwright ที่ล็อกอิน Vast.ai แล้ว (นอก repository)")
    ap.add_argument("--vast-url", default="https://cloud.vast.ai/instances/")
    ap.add_argument("--vast-settle-ms", type=int, default=1500)
    ap.add_argument("--no-vast", action="store_true", help="ไม่เปิด Vast.ai (ทดลองเท่านั้น)")
    ap.add_argument("--frames-dir", default=str(Path.home() / "hw-timelapse" / "frames"))
    ap.add_argument("--remote", help="user@host ของเครื่องที่เช่า")
    ap.add_argument("--ssh-port", type=int, default=22)
    ap.add_argument("--ssh-key", default=None)
    ap.add_argument("--remote-dir", default="evidence/evidence/live/timelapse/frames",
                    help="เทียบกับ home บนเครื่องที่เช่า (= ~/evidence/evidence/live/timelapse/frames/)")
    ap.add_argument("--no-upload", action="store_true")
    ap.add_argument("--interval", type=float, default=20.0)
    ap.add_argument("--quality", type=int, default=70)
    ap.add_argument("--phases", default="train,eval")
    ap.add_argument("--once", action="store_true", help="จับ 1 ภาพแล้วจบ (ไม่สน phase · ชื่อ test_0001.jpg)")
    a = ap.parse_args()

    phases = {p.strip() for p in a.phases.split(",") if p.strip()}
    frames = Path(a.frames_dir).expanduser()
    frames.mkdir(parents=True, exist_ok=True)
    state = None if a.no_vast else check_storage_state(a.storage_state or ap.error("ต้องมี --storage-state หรือ --no-vast"))
    up = None
    if not a.no_upload:
        if not a.remote:
            ap.error("ต้องมี --remote root@<host> (หรือ --no-upload)")
        up = Uploader(a)
        up.prepare()

    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        dash = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1).new_page()
        dash.goto(a.dashboard_url, wait_until="load")
        dash.wait_for_function("window.__dash && window.__dash.stateAt > 0", timeout=30000)
        vast = None
        if state:
            vctx = browser.new_context(storage_state=state, viewport={"width": 1160, "height": 520},  # สัดส่วนเท่าช่อง 1 (~604 × 270)
                                       bypass_csp=True)  # ให้ CSS เบลอที่ฉีดไม่ถูก CSP ของหน้าเว็บบล็อก
            vctx.add_init_script(BLUR_JS)  # เบลอตั้งแต่หน้าโหลด ก่อนวาดข้อมูล
            vast = vctx.new_page()
            vast.goto(a.vast_url, wait_until="domcontentloaded", timeout=60000)
        log(f"เริ่ม · ทุก {a.interval:g}s · phases {sorted(phases)} · frames {frames}")
        t_next = time.time()
        try:
            while True:
                phase = dash.evaluate("async () => (await window.dashRefresh()).phase")
                name = "test" if a.once else phase
                if a.once or phase in phases:
                    k = next_index(frames, name)
                    if k > MAX_FRAMES_PER_PHASE and not a.once:
                        log(f"   ⚠ ช่วง {name} ครบ {MAX_FRAMES_PER_PHASE} ภาพแล้ว (เกิน 60 นาที?) · ไม่จับต่อ")
                    else:
                        if vast:
                            ok = capture_vast(vast, a)
                            log(f"   Vast {'อัปเดต' if ok else 'ใช้ภาพเดิม'}")
                        dash.evaluate("window.dashRefresh()")
                        dash.wait_for_timeout(300)
                        path = frames / f"{name}_{k:04d}.jpg"
                        tmp = frames / f".{name}_{k:04d}.tmp.jpg"
                        shot_t = time.time()
                        dash.screenshot(path=str(tmp), type="jpeg", quality=a.quality)
                        os.replace(tmp, path)
                        kb = path.stat().st_size / 1024
                        log(f"{path.name} {kb:.0f} KB" + (f"  ⚠ เกิน {FRAME_CAP_KB} KB" if kb > FRAME_CAP_KB else ""))
                        if up:
                            up.send(path, shot_t)
                elif phase:
                    log(f"phase = {phase} · ไม่จับภาพ")
                if a.once:
                    time.sleep(3 if up else 0)
                    break
                t_next += a.interval
                while t_next < time.time():  # ช้ากว่าจังหวะ: ข้ามรอบที่เลยไปแล้ว
                    t_next += a.interval
                time.sleep(t_next - time.time())
        except KeyboardInterrupt:
            log("หยุด")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
