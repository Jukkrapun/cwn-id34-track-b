#!/usr/bin/env python3
"""Live Training Dashboard · เว็บบนเครื่องเรา (stdlib · ฟังเฉพาะ 127.0.0.1)

- GET /              หน้า dashboard 1280 × 720 (index.html)
- GET /api/state     ส่งต่อไปยัง agent.py บนเครื่องที่เช่าผ่าน SSH tunnel (ค่าเริ่มต้น http://127.0.0.1:8765)
- GET /vast/latest.jpg   ภาพหน้า Instances ของ Vast.ai ล่าสุดที่ capture.py จับ (เบลอแล้ว) จาก dashboard/runtime/

ใช้
  ssh -N -L 8765:127.0.0.1:8765 -p <ssh port> root@<host> &
  python3 dashboard/serve.py --port 8770 --agent http://127.0.0.1:8765
"""
import argparse
import json
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
RUNTIME = HERE / "runtime"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--agent", default="http://127.0.0.1:8765", help="agent.py ผ่าน SSH tunnel")
    ap.add_argument("--runtime", default=str(RUNTIME), help="โฟลเดอร์ภาพ Vast ล่าสุด (ไม่ commit)")
    a = ap.parse_args()
    runtime = Path(a.runtime)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def send(self, code, body, ctype):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path in ("/", "/index.html"):
                return self.send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
            if path == "/api/state":
                try:
                    with urllib.request.urlopen(a.agent.rstrip("/") + "/api/state", timeout=4) as r:
                        return self.send(200, r.read(), "application/json; charset=utf-8")
                except (urllib.error.URLError, OSError) as e:
                    body = json.dumps({"agent_error": f"{type(e).__name__}: {e}"[:200]}).encode()
                    return self.send(502, body, "application/json; charset=utf-8")
            if path == "/vast/latest.jpg":
                p = runtime / "vast_latest.jpg"
                if p.exists():
                    return self.send(200, p.read_bytes(), "image/jpeg")
                return self.send(404, b"", "image/jpeg")
            if path == "/vast/meta.json":
                p = runtime / "vast_latest.json"
                return self.send(200, p.read_bytes() if p.exists() else b"{}", "application/json")
            self.send(404, b"not found", "text/plain")

    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    print(f"dashboard on http://127.0.0.1:{a.port}/ · agent {a.agent}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
