#!/usr/bin/env python3
"""ตรวจ prepare_data.py · eval_val.py · train.py โดยไม่ใช้ GPU ไม่ใช้เน็ต และไม่ทิ้ง process ค้าง

1. common: SEED · 11 หมวด 27 เจตนา · system prompt · สูตรแบ่งข้อมูล · ตัวอย่างคำนวณมือของโจทย์หัวข้อ 6 (0.656 / 50.0 / 100.0)
2. prepare_data.py --dry-run --synthetic → split.json · DATA-CARD.md · train/val.jsonl (HW_DIR ชั่วคราว)
3. eval_val.py --dry-run กับ mock vLLM ที่รันเป็น thread ใน process นี้ (ปิดเมื่อจบ)
   ตรวจ schema ของ val_predictions.jsonl · answer คำนวณซ้ำจาก raw ได้ตรง · error 3 แบบ · --metrics-only ได้ค่าเดิม
4. train.py --dry-run --no_4bit กับ transformers/peft จำลอง (ต้องมี python ที่ import torch ได้: --train-python)
   ตรวจ train-log.csv 5 step · val-log.csv · train-config.json · model-card.json · weights/adapter/ · adapter.tar.gz

ใช้
  timeout 120 python3 selftest.py
  timeout 120 python3 selftest.py --train-python /path/to/venv/bin/python
"""
import argparse
import json
import math
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import common as C  # noqa: E402

FAILS = []


def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg, flush=True)
    if not cond:
        FAILS.append(msg)


def run(cmd, env, timeout=90):
    r = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        print(r.stdout[-3000:], r.stderr[-3000:], sep="\n")
    return r


# ---------------------------------------------------------------- 1. common
def test_common():
    print("[1] common", flush=True)
    check(C.SEED == 200011650, f"SEED = {C.SEED}")
    check(len(C.CATEGORIES) == 11 and len(C.INTENT_TO_CATEGORY) == 27, "11 หมวด · 27 เจตนา")
    p = C.load_system_prompt()
    check(all(c in p for c in C.CATEGORIES) and all(i in p for i in C.INTENT_TO_CATEGORY), "system prompt มีครบทุกชื่อ")
    check('{"category": "<CATEGORY>", "intent": "<intent>", "reply": "<reply>"}' in p, "system prompt มีรูปแบบ JSON")
    sys.path.insert(0, str(HERE))
    import prepare_data as P
    tp, vp, ti, vi = P.split_indices()
    check((len(tp), len(vp), len(ti), len(vi)) == (21498, 2687, 8000, 800), "กอง 21,498 / 2,687 → 8,000 / 800")
    check(all(i % 10 <= 7 for i in ti) and all(i % 10 == 8 for i in vi), "ไม่มีแถว i mod 10 = 9 · train ⊂ 0–7 · val ⊂ 8")
    check(ti == sorted(ti) and len(set(ti)) == 8000 and len(set(vi)) == 800, "เรียงจากน้อยไปมาก ไม่ซ้ำ")
    import random
    check(ti == sorted(random.Random(200011650).sample([i for i in range(26872) if i % 10 <= 7], 8000)), "train = สูตรโจทย์")
    check(vi == sorted(random.Random(200011650).sample([i for i in range(26872) if i % 10 == 8], 800)), "val = สูตรโจทย์")
    print(f"       train[:5]={ti[:5]} val[:5]={vi[:5]} sha(train ids)={C.sha256_text(','.join(map(str, ti)))[:12]}")

    # ตัวอย่างคำนวณมือ (โจทย์หัวข้อ 6)
    truth = ["ORDER", "ORDER", "REFUND", "REFUND", "PAYMENT", "PAYMENT"]
    pred = ["ORDER", "REFUND", "REFUND", "REFUND", "PAYMENT", "ORDER"]
    intents = ["cancel_order", "x", "get_refund", "x", "payment_issue", "x"]
    pairs = [(t, "cancel_order" if t == "ORDER" else ("get_refund" if t == "REFUND" else "payment_issue"),
              {"category": p_, "intent": it, "conf_pct": 90, "reply_len": 10}) for t, p_, it in zip(truth, pred, intents)]
    m = C.compute_metrics(pairs)
    check((m["macro_f1_category"], m["acc_intent"], m["json_valid_pct"]) == (0.656, 50.0, 100.0),
          f"ตัวอย่างโจทย์ → {m['macro_f1_category']} / {m['acc_intent']} / {m['json_valid_pct']}")
    m2 = C.compute_metrics([("ORDER", "track_order", None),
                            ("ORDER", "track_order", {"category": "BILLING", "intent": "track_order"}),
                            ("REFUND", "get_refund", {"category": "REFUND", "intent": "get_refund"})])
    check(m2["per_category"]["ORDER"]["fn"] == 2 and m2["per_category"]["REFUND"]["fp"] == 0
          and m2["macro_f1_category"] == 0.5 and m2["json_valid_pct"] == 66.7, "null / หมวดนอก 11 หมวด = FN ไม่เป็น FP")

    text = '{"category": "REFUND", "intent": "Get_Refund", "reply": "  Sure.  "}'
    toks = [(0, 12, '{"category":', -0.01), (12, 14, ' "', -0.01), (14, 17, "REF", -0.1), (17, 20, "UND", -0.2),
            (20, 22, '",', 0.0)]
    raw = {"text": text, "logprobs": C.category_logprobs(text, toks), "completion_tokens": 20}
    ans = C.answer_from_raw(raw)
    check([x["token"] for x in raw["logprobs"]] == ["REF", "UND"], "logprobs = token ของค่า category เท่านั้น")
    check(ans == {"category": "REFUND", "intent": "get_refund", "conf_pct": math.floor(math.exp(-0.3) * 100),
                  "reply_len": 5}, f"answer_from_raw → {ans}")
    check(C.answer_from_raw({"text": "no json", "logprobs": []}) is None, "ไม่มี JSON → answer = null")
    check(C.make_reply("  " + "a" * 299 + " b" + "c" * 50) == "a" * 299, "reply = response ตัด 300 ตัวอักษรแล้วตัดช่องว่างท้าย")


# ---------------------------------------------------------------- 2. prepare_data
def test_prepare(env):
    print("[2] prepare_data.py --dry-run --synthetic", flush=True)
    r = run([sys.executable, str(HERE / "prepare_data.py"), "--dry-run", "--synthetic"], env)
    check(r.returncode == 0, "exit 0")
    out = Path(env["HW_DIR"]) / "dryrun" / "train"
    data = Path(env["HW_DIR"]) / "dryrun" / "data"
    split = json.loads((out / "split.json").read_text(encoding="utf-8"))
    check(len(split["train"]) == 32 and len(split["val"]) == 32 and split["seed"] == C.SEED, "split.json 32 + 32 · seed")
    check(all(set(x) == {"id", "sha256"} and int(x["id"]) % 10 != 9 for x in split["train"] + split["val"]),
          "split.json = {id, sha256} · ไม่มี i mod 10 = 9")
    rows = C.read_jsonl(data / "val.jsonl")
    check([(r_["id"], C.sha256_text(r_["instruction"].strip())) for r_ in rows] ==
          [(x["id"], x["sha256"]) for x in split["val"]], "val.jsonl ตรงกับ split.json")
    card = (out / "DATA-CARD.md").read_text(encoding="utf-8")
    check("CDLA-Sharing-1.0" in card and "i mod 10 = 9" in card, "DATA-CARD.md มีสัญญาอนุญาตและกติกาแบ่งข้อมูล")
    check((out / "prompt.md").read_bytes() == C.PROMPT_MD.read_bytes(), "prompt.md คัดลอกไปที่ results/train")


# ---------------------------------------------------------------- 3. eval_val กับ mock vLLM (thread)
class MockVLLM(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    counter = {"k": 0}
    lock = threading.Lock()
    prompt = None

    def log_message(self, *a):
        pass

    def head(self, code, ctype, k):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("X-Request-Id", uuid.uuid4().hex)
        self.send_header("X-Upstream", f"127.0.0.1:800{1 + k % 2}")

    def do_GET(self):
        b = json.dumps({"data": [{"id": C.BASE_MODEL}, {"id": C.ADAPTER_NAME}]}).encode()
        self.head(200, "application/json", 0)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        with self.lock:
            self.counter["k"] += 1
            k = self.counter["k"]
        req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        ok = (self.headers.get("Authorization") == "Bearer test-key" and req["stream"] is True
              and req["temperature"] == 0 and req["max_tokens"] == 256 and req["logprobs"] is True
              and req["top_logprobs"] == 1 and req["stream_options"] == {"include_usage": True}
              and [m["role"] for m in req["messages"]] == ["system", "user"]
              and req["messages"][0]["content"] == self.prompt)
        if not ok or k == 3:  # คำขอผิดรูป → 400 · k = 3 → 500
            b = b'{"error":"bad request"}'
            self.head(400 if not ok else 500, "application/json", k)
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)
            return
        trained = req["model"] == C.ADAPTER_NAME
        m = re.search(r"help with (.+?) for", req["messages"][1]["content"])
        intent = m.group(1).replace(" ", "_") if m else "track_order"
        cat = C.INTENT_TO_CATEGORY.get(intent, "ORDER")
        if not trained and k % 4 == 0:
            cat = "ORDER"
        text = ("" if trained else "```json\n") + json.dumps({"category": cat, "intent": intent, "reply": "Sure, I can help."})
        if k in (7, 40):
            text = "I cannot answer in JSON."
        toks = re.findall(r"\w+|\W", text)
        self.head(200, "text/event-stream", k)
        self.send_header("Transfer-Encoding", "chunked")
        self.end_headers()

        def send(obj):
            line = ("data: " + (obj if isinstance(obj, str) else json.dumps(obj)) + "\n\n").encode()
            self.wfile.write(b"%x\r\n" % len(line) + line + b"\r\n")
            self.wfile.flush()
        send({"choices": [{"index": 0, "delta": {"role": "assistant", "content": ""}, "logprobs": None}]})
        for j, t in enumerate(toks):
            if k == 11 and j == 5:  # สตรีมขาดกลางทาง
                self.wfile.write(b"0\r\n\r\n")
                self.close_connection = True
                return
            lp = math.log(0.5 + (k % 40) / 100) if t == cat else (-0.01 if t.isalpha() else 0.0)
            send({"choices": [{"index": 0, "delta": {"content": t},
                               "logprobs": {"content": [{"token": t, "logprob": lp, "top_logprobs": []}]}}]})
        send({"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
        send({"choices": [], "usage": {"prompt_tokens": 300, "completion_tokens": len(toks),
                                       "total_tokens": 300 + len(toks)}})
        send("[DONE]")
        self.wfile.write(b"0\r\n\r\n")


def test_eval(env):
    print("[3] eval_val.py --dry-run กับ mock vLLM (thread)", flush=True)
    MockVLLM.prompt = C.load_system_prompt()
    srv = ThreadingHTTPServer(("127.0.0.1", 0), MockVLLM)
    srv.daemon_threads = True
    th = threading.Thread(target=srv.serve_forever, kwargs={"poll_interval": 0.1}, daemon=True)
    th.start()
    try:
        e = dict(env, AI_API_KEY="test-key")
        r = run([sys.executable, str(HERE / "eval_val.py"), "--dry-run", "--overwrite", "--timeout", "10",
                 "--base-url", f"http://127.0.0.1:{srv.server_address[1]}"], e)
    finally:
        srv.shutdown()
        srv.server_close()
    check(r.returncode == 0, "exit 0")
    out = Path(env["HW_DIR"]) / "dryrun" / "train"
    recs = C.read_jsonl(out / "val_predictions.jsonl")
    keys = {"tag", "id", "model", "request_id", "x_upstream", "t_send", "t_recv", "status", "raw", "answer", "truth", "error"}
    check(len(recs) == 64 and all(set(x) == keys for x in recs), f"64 บรรทัด ({len(recs)}) · ช่องตาม schema")
    check(len({(x["model"], x["id"]) for x in recs}) == 64 and {x["model"] for x in recs} == {"baseline", "trained"},
          "1 บรรทัดต่อ (model, id) ไม่ซ้ำ")
    ts_re = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
    check(all(x["tag"] == C.TAG and ts_re.match(x["t_send"]) and ts_re.match(x["t_recv"]) and isinstance(x["status"], int)
              and re.fullmatch(r"[0-9a-f]{32}", x["request_id"] or "") and x["x_upstream"] for x in recs),
          "tag · t_send/t_recv ISO มิลลิวินาที · request_id 32 hex · x_upstream")
    check(all(x["answer"] == (C.answer_from_raw(x["raw"]) if x["error"] in (None, "unparseable_json") else None)
              for x in recs), "answer คำนวณซ้ำจาก raw ได้ตรงทุกบรรทัด")
    errs = sorted(x["error"] for x in recs if x["error"])
    check(errs == ["http_500", "stream_broken", "unparseable_json", "unparseable_json"], f"error ที่คาด {errs}")
    confs = {x["answer"]["conf_pct"] for x in recs if x["answer"]}
    check(len(confs) > 5 and all(0 <= c <= 100 for c in confs), "conf_pct จาก logprobs ไม่คงที่ · 0–100")
    check(all(set(x["raw"]) == {"text", "logprobs", "completion_tokens"} for x in recs), "raw = text · logprobs · completion_tokens")
    vm = json.loads((out / "val_metrics.json").read_text(encoding="utf-8"))
    r2 = run([sys.executable, str(HERE / "eval_val.py"), "--dry-run", "--metrics-only"], env)
    vm2 = json.loads((out / "val_metrics.json").read_text(encoding="utf-8"))
    same = all(vm["models"][m][k] == vm2["models"][m][k] for m in ("baseline", "trained")
               for k in ("macro_f1_category", "acc_intent", "json_valid_pct"))
    check(r2.returncode == 0 and same, "--metrics-only คำนวณซ้ำจากไฟล์ได้ค่าเดิม")
    t, b = vm["models"]["trained"], vm["models"]["baseline"]
    check(t["json_valid_pct"] == 96.9 and b["json_valid_pct"] == 90.6 and t["acc_intent"] == 96.9
          and t["macro_f1_category"] > b["macro_f1_category"],
          f"trained {t['macro_f1_category']}/{t['acc_intent']}/{t['json_valid_pct']} · "
          f"baseline {b['macro_f1_category']}/{b['acc_intent']}/{b['json_valid_pct']}")


# ---------------------------------------------------------------- 4. train.py กับ transformers/peft จำลอง
STUB_RUNNER = r'''
import json, re, sys, types, runpy
from pathlib import Path
from types import SimpleNamespace
import torch
from torch import nn

SPECIAL = {"<|im_end|>": 256, "<|endoftext|>": 257, "<|im_start|>": 258}

class Tok:
    eos_token, eos_token_id = "<|im_end|>", 256
    pad_token, pad_token_id = "<|endoftext|>", 257
    @classmethod
    def from_pretrained(cls, name):
        return cls()
    def convert_tokens_to_ids(self, t):
        return SPECIAL[t]
    def apply_chat_template(self, msgs, tokenize=False, add_generation_prompt=False):
        s = "".join(f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>\n" for m in msgs)
        return s + ("<|im_start|>assistant\n" if add_generation_prompt else "")
    def __call__(self, text, add_special_tokens=False):
        ids = []
        for part in re.split(r"(<\|im_end\|>|<\|endoftext\|>|<\|im_start\|>)", text):
            ids += [SPECIAL[part]] if part in SPECIAL else list(part.encode("utf-8"))
        return {"input_ids": ids}
    def batch_decode(self, rows, skip_special_tokens=True):
        return [bytes(i for i in r.tolist() if i < 256).decode("utf-8", "replace") for r in rows]

class Decoder(nn.Module):
    def __init__(self):
        super().__init__()
        self.emb, self.lin = nn.Embedding(260, 16), nn.Linear(16, 16)
    def forward(self, input_ids, attention_mask=None, use_cache=False):
        return SimpleNamespace(last_hidden_state=torch.tanh(self.lin(self.emb(input_ids))))

class LM(nn.Module):
    def __init__(self):
        super().__init__()
        self.model, self.lm_head = Decoder(), nn.Linear(16, 260, bias=False)
        self.config, self.generation_config = SimpleNamespace(use_cache=True), None
    @classmethod
    def from_pretrained(cls, name, dtype=None, **kw):
        torch.manual_seed(0)
        return cls()
    def get_decoder(self):
        return self.model
    def get_output_embeddings(self):
        return self.lm_head
    def gradient_checkpointing_enable(self, **kw):
        pass
    def enable_input_require_grads(self):
        pass
    @torch.no_grad()
    def generate(self, input_ids, attention_mask=None, max_new_tokens=8, **kw):
        ids = input_ids
        for _ in range(max_new_tokens):
            nxt = self.lm_head(self.model(ids).last_hidden_state[:, -1]).argmax(-1, keepdim=True)
            ids = torch.cat([ids, nxt], 1)
        return ids

class LoraLinear(nn.Module):
    def __init__(self, base, r):
        super().__init__()
        self.base, self.A, self.B = base, nn.Parameter(torch.randn(r, base.in_features) * 0.01), nn.Parameter(torch.zeros(base.out_features, r))
    def forward(self, x):
        return self.base(x) + x @ self.A.T @ self.B.T

class PeftModel(nn.Module):
    def __init__(self, base, cfg):
        super().__init__()
        for p in base.parameters():
            p.requires_grad_(False)
        base.model.lin = LoraLinear(base.model.lin, cfg.r)
        self.base_model, self.cfg = base, cfg
    def get_base_model(self):
        return self.base_model
    @property
    def config(self):
        return self.base_model.config
    def generate(self, **kw):
        return self.base_model.generate(**kw)
    def save_pretrained(self, d):
        d = Path(d); d.mkdir(parents=True, exist_ok=True)
        (d / "adapter_config.json").write_text(json.dumps({"r": self.cfg.r, "lora_alpha": self.cfg.lora_alpha,
                                                           "target_modules": self.cfg.target_modules}))
        torch.save({k: v for k, v in self.state_dict().items() if ".A" in k or ".B" in k}, d / "adapter_model.safetensors")
        (d / "README.md").write_text("stub adapter\n")

class GenerationConfig:
    def __init__(self, **kw):
        self.__dict__.update(kw)

tf = types.ModuleType("transformers")
tf.__version__ = "5.0.0-stub"
tf.AutoTokenizer, tf.AutoModelForCausalLM, tf.GenerationConfig = Tok, LM, GenerationConfig
tf.BitsAndBytesConfig = GenerationConfig
tf.set_seed = lambda s: torch.manual_seed(s)
pf = types.ModuleType("peft")
pf.__version__ = "0.0-stub"
pf.LoraConfig = lambda **kw: SimpleNamespace(**kw)
pf.get_peft_model = PeftModel
pf.prepare_model_for_kbit_training = lambda m, **kw: m
np_ = types.ModuleType("numpy")
np_.random = SimpleNamespace(seed=lambda s: None)
sys.modules.update({"transformers": tf, "peft": pf})
try:
    import numpy  # noqa: F401  (ของจริงถ้ามี)
except ImportError:
    import torch._dynamo  # noqa: F401  (โหลดก่อนใส่ numpy จำลอง · dynamo อ่าน np.fft ตอน import)
    sys.modules["numpy"] = np_
sys.argv = [sys.argv[1]] + sys.argv[2:]
runpy.run_path(sys.argv[0], run_name="__main__")
'''


def test_train(env, py):
    print(f"[4] train.py --dry-run --no_4bit · transformers/peft จำลอง · {py}", flush=True)
    probe = subprocess.run([py, "-c", "import torch"], capture_output=True, timeout=60)
    if probe.returncode != 0:
        print("  SKIP ไม่มี torch ใน python นี้ (ใส่ --train-python)")
        return
    runner = Path(env["HW_DIR"]) / "stub_runner.py"
    runner.write_text(STUB_RUNNER, encoding="utf-8")
    r = run([py, str(runner), str(HERE / "train.py"), "--dry-run", "--no_4bit", "--model", "stub/tiny",
             "--max_len", "4096", "--val_gen_tokens", "4", "--lora_rank", "4"], env, timeout=100)
    print("\n".join("       " + ln for ln in r.stdout.strip().splitlines()[-8:]))
    check(r.returncode == 0, "exit 0")
    out = Path(env["HW_DIR"]) / "dryrun" / "train"
    tl = (out / "train-log.csv").read_text(encoding="utf-8").splitlines()
    check(tl[0] == "tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb" and len(tl) == 6, f"train-log.csv หัว + 5 step ({len(tl) - 1})")
    rows = [ln.split(",") for ln in tl[1:]]
    check(all(x[0] == C.TAG for x in rows) and [int(x[2]) for x in rows] == [1, 2, 3, 4, 5]
          and all(math.isfinite(float(x[4])) and float(x[5]) > 0 for x in rows), "tag ทุกบรรทัด · step 1–5 · loss/lr เป็นตัวเลข")
    vl = (out / "val-log.csv").read_text(encoding="utf-8").splitlines()
    check(vl[0] == "tag,ts_utc,epoch,step,val_loss,val_metric" and len(vl) == 3 and all(x.startswith(C.TAG + ",") for x in vl[1:]),
          f"val-log.csv หัว + {len(vl) - 1} บรรทัด (epoch 1 · step 5)")
    cfg = json.loads((out / "train-config.json").read_text(encoding="utf-8"))
    need = ["tag", "base_model", "method", "seed", "epochs", "batch_size", "learning_rate", "lora_rank", "gpus",
            "selected_checkpoint", "warmup_steps"]
    check(all(k in cfg for k in need) and cfg["seed"] == C.SEED and cfg["tag"] == C.TAG and cfg["selected_checkpoint"],
          f"train-config.json มี {', '.join(need)}")
    card = json.loads((out / "model-card.json").read_text(encoding="utf-8"))
    tar = out / "weights" / "adapter.tar.gz"
    check(all(k in card for k in ("tag", "base_model", "train_seconds", "best_epoch", "files"))
          and card["files"][0]["sha256"] == C.sha256_file(tar) and card["files"][0]["bytes"] == tar.stat().st_size,
          "model-card.json · sha256/bytes ของ adapter.tar.gz ตรง")
    ad = out / "weights" / "adapter"
    check((ad / "adapter_config.json").exists() and (ad / "adapter_model.safetensors").exists(), "weights/adapter/ มีไฟล์ adapter")
    with tarfile.open(tar) as tf:
        names = tf.getnames()
    check(names and all(n.startswith("adapter/") for n in names), f"adapter.tar.gz แตกได้ adapter/ ({len(names)} ไฟล์)")
    prog = json.loads((out / "progress.json").read_text(encoding="utf-8"))
    check(prog["status"] == "done", "progress.json status = done")
    if (out / "curves.png").exists():
        check((out / "curves.png").read_bytes()[:4] == b"\x89PNG", "curves.png")
    else:
        print("  SKIP curves.png (python นี้ไม่มี matplotlib)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--train-python", default=sys.executable, help="python ที่ import torch ได้ (ไม่ต้องมี transformers/peft)")
    ap.add_argument("--keep", action="store_true", help="ไม่ลบ HW_DIR ชั่วคราว")
    a = ap.parse_args()
    tmp = tempfile.mkdtemp(prefix="b09-selftest-")
    env = dict(os.environ, HW_DIR=tmp, PYTHONDONTWRITEBYTECODE="1")
    env.pop("AI_API_KEY", None)
    try:
        test_common()
        test_prepare(env)
        test_eval(env)
        test_train(env, a.train_python)
    finally:
        if a.keep:
            print(f"HW_DIR = {tmp}")
        else:
            import shutil
            shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{'PASS' if not FAILS else 'FAIL'} · {len(FAILS)} ข้อไม่ผ่าน", flush=True)
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
