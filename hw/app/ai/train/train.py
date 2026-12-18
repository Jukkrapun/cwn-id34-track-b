#!/usr/bin/env python3
"""M2 · QLoRA fine-tune Qwen/Qwen3-4B-Instruct-2507 ให้ตอบ JSON {category, intent, reply} (ช่วง phase = train)

- โมเดลตั้งต้นโหลดแบบ 4-bit NF4 (double quant · compute bf16) · เทรนเฉพาะ LoRA บน q,k,v,o,gate,up,down
- ข้อความเทรน = chat template ของ Qwen: system prompt จาก ai/prompt.md + ข้อความลูกค้า → คำตอบ JSON + <|im_end|>
  loss เฉพาะ token ของคำตอบ (logits คำนวณเฉพาะตำแหน่งที่มี label เพื่อลดหน่วยความจำ)
- seed = SEED ของข้อนี้ (200011650) กับทุกไลบรารีและลำดับข้อมูลทุก epoch
- transformers 5: ตารางเรียน lr ใช้ warmup_steps (จำนวน step) แล้ว cosine · โหลดโมเดลด้วย dtype= · ไม่ตั้ง HF_HUB_OFFLINE
- งบเวลา: หยุดเทรนก่อนครบ --time_budget_min (55 นาที) โดยกันเวลาไว้สำหรับวัด validation และบันทึกไฟล์
  นาฬิกาเริ่มที่เวลาเริ่มสคริปต์ หรือเวลาแก้ไข ~/hw/PHASE ถ้าไฟล์นั้นเขียนว่า train ไว้ก่อนแล้ว (ไม่เกิน 60 นาที)
  ช่วง phase train ของโจทย์ต้องไม่เกิน 60 นาที → เปิดสคริปต์นี้ทันทีหลัง `echo train > ~/hw/PHASE`
- ทุก epoch (และตอนหยุดก่อนครบ) วัด val_loss และ val_metric = macro_f1_category บน validation 800 แถว
  (generate แบบ greedy ไม่เกิน --val_gen_tokens token แล้วอ่าน "category" ด้วย regex เดียวกับ DESIGN 6.4)
  เลือก checkpoint จาก validation เท่านั้น: val_metric สูงสุด แล้ว val_loss ต่ำสุด

เขียนขณะรันลง <out_dir> (ค่าเริ่มต้น ~/hw/results/train/)
  train-log.csv   1 บรรทัดต่อ optimizer step: tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb
  val-log.csv     1 บรรทัดต่อ epoch:          tag,ts_utc,epoch,step,val_loss,val_metric
                  (+ epoch 0 ก่อนเทรนเมื่อใส่ --eval_before · epoch ทศนิยมเมื่อหยุดกลาง epoch)
  train-config.json · progress.json · curves.png · model-card.json
  weights/adapter/ (LoRA สำหรับ vLLM --lora-modules trained=...) · weights/adapter.tar.gz (asset ใน Release)
checkpoint ทุก epoch เก็บที่ --ckpt_dir (ค่าเริ่มต้น ~/hw/work/ckpt · ไม่อยู่ใน results)

ใช้
  python3 train.py                 # ของจริง (หลัง prepare_data.py)
  python3 train.py --dry-run       # ซ้อม: 32 แถว 5 step เขียนลง ~/hw/dryrun/train
                                   # (ก่อนหน้า: python3 prepare_data.py --dry-run)
  python3 selftest.py              # ตรวจ loop · ล็อก · asset โดยไม่ใช้ GPU (transformers/peft จำลอง)
"""
import time

T0 = time.time()  # นาฬิกางบเวลาเริ่มก่อน import ไลบรารีหนัก

import argparse  # noqa: E402
import csv  # noqa: E402
import gzip  # noqa: E402
import io  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import os  # noqa: E402
import random  # noqa: E402
import re  # noqa: E402
import shutil  # noqa: E402
import sys  # noqa: E402
import tarfile  # noqa: E402
from pathlib import Path  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common as C  # noqa: E402

TARGET_MODULES = ["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]
INTENT_VALUE_RE = re.compile(r'"intent"\s*:\s*"([^"]*)"')
TRAIN_COLS = ["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"]
VAL_COLS = ["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"]


def parse_args():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data_dir", default=None, help="ที่อยู่ train.jsonl · val.jsonl (ค่าเริ่มต้น ~/hw/data)")
    ap.add_argument("--out_dir", default=None, help="ค่าเริ่มต้น ~/hw/results/train (dry-run: ~/hw/dryrun/train)")
    ap.add_argument("--ckpt_dir", default=None, help="ค่าเริ่มต้น ~/hw/work/ckpt (dry-run: ~/hw/dryrun/ckpt)")
    ap.add_argument("--model", default=C.BASE_MODEL)
    ap.add_argument("--epochs", type=int, default=2)
    ap.add_argument("--micro_batch", type=int, default=8, help="จำนวนแถวต่อ forward")
    ap.add_argument("--grad_accum", type=int, default=2, help="batch_size ต่อ optimizer step = micro_batch × grad_accum")
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--warmup_steps", type=int, default=30)
    ap.add_argument("--weight_decay", type=float, default=0.0)
    ap.add_argument("--max_grad_norm", type=float, default=1.0)
    ap.add_argument("--lora_rank", type=int, default=16)
    ap.add_argument("--lora_alpha", type=int, default=32)
    ap.add_argument("--lora_dropout", type=float, default=0.05)
    ap.add_argument("--max_len", type=int, default=512)
    ap.add_argument("--time_budget_min", type=float, default=55.0, help="หยุดทุกอย่าง (รวมวัดผลและบันทึก) ก่อนเวลานี้")
    ap.add_argument("--eval_batch", type=int, default=16)
    ap.add_argument("--val_gen_batch", type=int, default=32)
    ap.add_argument("--val_gen_tokens", type=int, default=40)
    ap.add_argument("--eval_before", action="store_true", help="วัด epoch 0 (ก่อนเทรน) ด้วย · ใช้งบเวลาเพิ่ม 1 รอบวัด")
    ap.add_argument("--no_grad_ckpt", action="store_true", help="ปิด gradient checkpointing (เร็วขึ้น ใช้ VRAM มากขึ้น)")
    ap.add_argument("--max_steps", type=int, default=0, help="จำกัดจำนวน optimizer step (0 = ตาม epochs)")
    ap.add_argument("--dry-run", action="store_true", help="ซ้อม: 32 แถวต่อชุด 5 step")
    ap.add_argument("--no_4bit", action="store_true", help="ทดสอบบน CPU ด้วยโมเดลจิ๋วเท่านั้น (method = lora)")
    a = ap.parse_args()
    if a.dry_run:
        a.max_steps = a.max_steps or 5
        a.micro_batch, a.grad_accum = min(a.micro_batch, 4), min(a.grad_accum, 2)
        a.warmup_steps = min(a.warmup_steps, 2)
    root = C.DRYRUN_DIR if a.dry_run else None
    a.data_dir = Path(a.data_dir or (root / "data" if root and (root / "data" / "train.jsonl").exists() else C.DATA_DIR)).expanduser()
    a.out_dir = Path(a.out_dir or (root / "train" if root else C.RESULTS_TRAIN)).expanduser()
    a.ckpt_dir = Path(a.ckpt_dir or (root / "ckpt" if root else C.HW_DIR / "work" / "ckpt")).expanduser()
    return a


# ---------------------------------------------------------------- ล็อก CSV (เขียนทีละบรรทัดแล้ว flush)
class CsvLog:
    def __init__(self, path, cols):
        self.f = open(path, "w", newline="", encoding="utf-8")
        self.w = csv.writer(self.f)
        self.w.writerow(cols)
        self.f.flush()

    def row(self, values):
        self.w.writerow(values)
        self.f.flush()
        os.fsync(self.f.fileno())


def fmt(x, nd=6):
    return "" if x is None else (f"{x:.{nd}g}" if isinstance(x, float) else str(x))


# ---------------------------------------------------------------- ข้อมูล
def encode_rows(tok, system_prompt, rows, max_len, im_end_id):
    """prompt = chat template (add_generation_prompt) · completion = JSON เป้าหมาย + <|im_end|> (tokenize แยกเหมือนตอน generate)"""
    out, cut = [], 0
    for r in rows:
        C.check_row_index(r["row"])
        prompt = tok.apply_chat_template(C.build_messages(system_prompt, r["instruction"]),
                                         tokenize=False, add_generation_prompt=True)
        p_ids = tok(prompt, add_special_tokens=False)["input_ids"]
        c_ids = tok(C.target_json(r["category"], r["intent"], r["reply"]), add_special_tokens=False)["input_ids"] + [im_end_id]
        ids = p_ids + c_ids
        if len(ids) > max_len:
            cut += 1
            ids = ids[:max_len]
        labels = ([-100] * len(p_ids) + c_ids)[:len(ids)]
        out.append({"id": r["id"], "input_ids": ids, "labels": labels, "prompt_ids": p_ids,
                    "category": r["category"], "intent": r["intent"]})
    return out, cut


def check_template(tok, system_prompt, row):
    """คำตอบเป้าหมายต้องต่อท้าย prompt ได้ตรงกับ chat template ของบทสนทนาเต็ม (ไม่มี <think> หรือส่วนเกิน)"""
    msgs = C.build_messages(system_prompt, row["instruction"])
    prompt = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
    target = C.target_json(row["category"], row["intent"], row["reply"])
    full = tok.apply_chat_template(msgs + [{"role": "assistant", "content": target}], tokenize=False)
    if not full.startswith(prompt + target + "<|im_end|>"):
        print("WARN: chat template ของบทสนทนาเต็มไม่เท่ากับ prompt + คำตอบ + <|im_end|>", flush=True)


def collate(batch, pad_id, torch):
    n = max(len(b["input_ids"]) for b in batch)
    ids = torch.full((len(batch), n), pad_id, dtype=torch.long)
    lab = torch.full((len(batch), n), -100, dtype=torch.long)
    att = torch.zeros((len(batch), n), dtype=torch.long)
    for k, b in enumerate(batch):
        L = len(b["input_ids"])
        ids[k, :L] = torch.tensor(b["input_ids"])
        lab[k, :L] = torch.tensor(b["labels"])
        att[k, :L] = 1
    return ids, att, lab


def chunks(xs, n):
    return [xs[i:i + n] for i in range(0, len(xs), n)]


# ---------------------------------------------------------------- loss (logits เฉพาะตำแหน่งที่มี label)
def loss_sum(model, ids, att, lab, ctx, F):
    base = model.get_base_model()
    with ctx():
        hidden = base.get_decoder()(input_ids=ids, attention_mask=att, use_cache=False).last_hidden_state
        y = lab[:, 1:]
        m = y != -100
        logits = base.get_output_embeddings()(hidden[:, :-1][m])
    return F.cross_entropy(logits.float(), y[m], reduction="sum"), int(m.sum())


# ---------------------------------------------------------------- main
def budget_clock_start(dry_run):
    """เวลาเริ่มนับงบ = เวลาเริ่มสคริปต์ หรือ mtime ของ ~/hw/PHASE ถ้าเขียนว่า train ไว้ก่อนหน้า (ไม่เกิน 60 นาที)"""
    global T0
    phase = C.HW_DIR / "PHASE"
    try:
        name, mtime = phase.read_text(encoding="utf-8").strip(), phase.stat().st_mtime
    except OSError:
        return "script start"
    if dry_run or name != "train" or not (T0 - 3600 < mtime < T0):
        return "script start"
    T0 = mtime
    return f"{phase} (train since {C.utc_now_iso(mtime)})"


def main():
    a = parse_args()
    clock = budget_clock_start(a.dry_run)
    budget_s = a.time_budget_min * 60
    print(f"time budget {a.time_budget_min} min · clock starts at {clock} · elapsed {elapsed_since_t0() / 60:.1f} min",
          flush=True)
    a.out_dir.mkdir(parents=True, exist_ok=True)
    a.ckpt_dir.mkdir(parents=True, exist_ok=True)
    (a.out_dir / "weights").mkdir(exist_ok=True)

    import numpy as np
    import torch
    import torch.nn.functional as F
    import transformers
    import peft
    from transformers import AutoModelForCausalLM, AutoTokenizer, GenerationConfig
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training

    random.seed(C.SEED)
    np.random.seed(C.SEED)
    transformers.set_seed(C.SEED)
    torch.manual_seed(C.SEED)
    cuda = torch.cuda.is_available()
    if not cuda and not a.no_4bit:
        raise SystemExit("ไม่พบ GPU · QLoRA 4-bit ต้องใช้ CUDA (ทดสอบบน CPU ใช้ --no_4bit กับโมเดลจิ๋ว)")
    device = torch.device("cuda:0" if cuda else "cpu")
    bf16 = cuda and torch.cuda.is_bf16_supported()

    def ctx():
        return torch.autocast("cuda", dtype=torch.bfloat16) if bf16 else torch.autocast("cpu", enabled=False)

    def gpu_mem_mb():
        return int(torch.cuda.memory_reserved(device) / 2**20) if cuda else 0

    elapsed = elapsed_since_t0

    # ---------- ข้อมูล
    system_prompt = C.load_system_prompt()
    train_rows = C.read_jsonl(a.data_dir / "train.jsonl")
    val_rows = C.read_jsonl(a.data_dir / "val.jsonl")
    if a.dry_run:  # 32 แถวกระจายทั้งไฟล์ (ไฟล์เรียงตาม intent)
        train_rows = train_rows[::max(1, len(train_rows) // 32)][:32]
        val_rows = val_rows[::max(1, len(val_rows) // 32)][:32]
    elif (len(train_rows), len(val_rows)) != (C.N_TRAIN, C.N_VAL):
        raise SystemExit(f"train/val ต้องเป็น {C.N_TRAIN}/{C.N_VAL} แถว ได้ {len(train_rows)}/{len(val_rows)}")
    assert not {r["id"] for r in train_rows} & {r["id"] for r in val_rows}

    tok = AutoTokenizer.from_pretrained(a.model)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    im_end_id = tok.convert_tokens_to_ids("<|im_end|>")
    stop_ids = sorted({im_end_id, tok.eos_token_id} - {None})
    check_template(tok, system_prompt, train_rows[0])
    train_enc, cut_t = encode_rows(tok, system_prompt, train_rows, a.max_len, im_end_id)
    val_enc, cut_v = encode_rows(tok, system_prompt, val_rows, a.max_len, im_end_id)
    lens = [len(e["input_ids"]) for e in train_enc]
    print(f"train={len(train_enc)} val={len(val_enc)} tokens/row mean={sum(lens) / len(lens):.0f} max={max(lens)} "
          f"truncated={cut_t + cut_v}", flush=True)

    # ---------- โมเดล
    if a.no_4bit:
        model = AutoModelForCausalLM.from_pretrained(a.model, dtype=torch.bfloat16 if bf16 else torch.float32).to(device)
        if not a.no_grad_ckpt:
            model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
            model.enable_input_require_grads()
    else:
        from transformers import BitsAndBytesConfig
        bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                                 bnb_4bit_compute_dtype=torch.bfloat16)
        model = AutoModelForCausalLM.from_pretrained(a.model, quantization_config=bnb, dtype=torch.bfloat16,
                                                     device_map={"": 0})
        model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=not a.no_grad_ckpt,
                                                gradient_checkpointing_kwargs={"use_reentrant": False})
    model.config.use_cache = False
    lora = LoraConfig(r=a.lora_rank, lora_alpha=a.lora_alpha, lora_dropout=a.lora_dropout, bias="none",
                      task_type="CAUSAL_LM", target_modules=TARGET_MODULES)
    model = get_peft_model(model, lora)
    n_trainable = sum(p.numel() for p in model.parameters() if p.requires_grad)
    print(f"trainable params={n_trainable:,} · model loaded at {elapsed():.0f}s", flush=True)

    # ---------- ตารางเรียน (transformers 5: ใช้ warmup_steps เป็นจำนวน step)
    n_micro = math.ceil(len(train_enc) / a.micro_batch)
    steps_per_epoch = math.ceil(n_micro / a.grad_accum)
    max_steps = steps_per_epoch * a.epochs
    if a.max_steps:
        max_steps = min(max_steps, a.max_steps) if not a.dry_run else a.max_steps
    warmup_steps = min(a.warmup_steps, max(1, max_steps // 10)) if a.dry_run else a.warmup_steps
    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=a.lr, weight_decay=a.weight_decay, betas=(0.9, 0.999))

    def lr_lambda(step):  # step = จำนวน optimizer step ที่ทำไปแล้ว
        if step < warmup_steps:
            return (step + 1) / (warmup_steps + 1)
        prog = (step - warmup_steps) / max(1, max_steps - warmup_steps)
        return 0.5 * (1 + math.cos(math.pi * min(1.0, prog)))
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lr_lambda)

    method = "lora" if a.no_4bit else "qlora"
    config = {
        "tag": C.TAG, "base_model": a.model, "method": method, "seed": C.SEED,
        "epochs": a.epochs if not a.dry_run else round(max_steps / steps_per_epoch, 4),
        "batch_size": a.micro_batch * a.grad_accum, "micro_batch_size": a.micro_batch, "grad_accum": a.grad_accum,
        "learning_rate": a.lr, "lr_schedule": "linear warmup then cosine to 0", "warmup_steps": warmup_steps,
        "optimizer": "AdamW (torch)", "weight_decay": a.weight_decay, "max_grad_norm": a.max_grad_norm,
        "lora_rank": a.lora_rank, "lora_alpha": a.lora_alpha, "lora_dropout": a.lora_dropout,
        "target_modules": TARGET_MODULES, "trainable_params": n_trainable,
        "quantization": None if a.no_4bit else "bitsandbytes 4-bit NF4 · double quant · compute bf16",
        "gradient_checkpointing": not a.no_grad_ckpt, "max_len": a.max_len,
        "loss": "cross-entropy on assistant tokens only (JSON + <|im_end|>)",
        "gpus": 1, "gpu_name": torch.cuda.get_device_name(0) if cuda else "cpu",
        "n_train": len(train_enc), "n_val": len(val_enc), "steps_per_epoch": steps_per_epoch, "max_steps": max_steps,
        "max_tokens": C.MAX_TOKENS, "adapter_name": C.ADAPTER_NAME,
        "prompt_sha256": C.sha256_text(system_prompt), "time_budget_min": a.time_budget_min,
        "time_budget_clock": clock,
        "val_metric": f"macro_f1_category on validation (greedy, first {a.val_gen_tokens} new tokens)",
        "checkpoint_rule": "highest val_metric, then lowest val_loss (validation only)",
        "selected_checkpoint": None, "epochs_completed": None, "stopped_by_time_budget": None,
        "dry_run": a.dry_run,
        "versions": {"python": sys.version.split()[0], "torch": torch.__version__,
                     "transformers": transformers.__version__, "peft": peft.__version__},
        "started_utc": C.utc_now_iso(T0),
    }
    C.write_json(a.out_dir / "train-config.json", config)

    train_log = CsvLog(a.out_dir / "train-log.csv", TRAIN_COLS)
    val_log = CsvLog(a.out_dir / "val-log.csv", VAL_COLS)
    hist_train, hist_val = [], []

    # ---------- วัด validation
    # greedy · แทน generation_config ของโมเดลทั้งก้อน (Qwen ตั้ง do_sample=True ไว้ ห้ามให้ถูก merge เข้ามา)
    gen_cfg = GenerationConfig(max_new_tokens=a.val_gen_tokens, do_sample=False, pad_token_id=tok.pad_token_id,
                               eos_token_id=stop_ids)
    model.get_base_model().generation_config = gen_cfg

    @torch.no_grad()
    def val_loss():
        model.eval()
        tot, n = 0.0, 0
        for ch in chunks(val_enc, a.eval_batch):
            ids, att, lab = (t.to(device) for t in collate(ch, tok.pad_token_id, torch))
            s, k = loss_sum(model, ids, att, lab, ctx, F)
            tot, n = tot + float(s), n + k
        return tot / max(1, n)

    @torch.no_grad()
    def val_metric():
        model.eval()
        model.config.use_cache = True
        pairs = []
        for ch in chunks(val_enc, a.val_gen_batch):
            L = max(len(e["prompt_ids"]) for e in ch)
            ids = torch.tensor([[tok.pad_token_id] * (L - len(e["prompt_ids"])) + e["prompt_ids"] for e in ch], device=device)
            att = torch.tensor([[0] * (L - len(e["prompt_ids"])) + [1] * len(e["prompt_ids"]) for e in ch], device=device)
            with ctx():
                out = model.generate(input_ids=ids, attention_mask=att, max_new_tokens=a.val_gen_tokens,
                                     do_sample=False, use_cache=True)
            for e, text in zip(ch, tok.batch_decode(out[:, L:], skip_special_tokens=True)):
                mc, mi = C.CATEGORY_VALUE_RE.search(text), INTENT_VALUE_RE.search(text)
                ans = {"category": mc.group(1).strip().upper(), "intent": mi.group(1).strip().lower() if mi else ""} if mc else None
                pairs.append((e["category"], e["intent"], ans))
        model.config.use_cache = False
        return C.compute_metrics(pairs)

    eval_secs = [180.0]  # ประมาณเวลาวัด 1 รอบ (อัปเดตจากของจริง)

    def evaluate(epoch, step):
        t = time.time()
        vl = val_loss()
        vm = val_metric()
        eval_secs.append(time.time() - t)
        row = {"epoch": epoch, "step": step, "val_loss": vl, "val_metric": vm["macro_f1_category"],
               "acc_intent_approx": vm["acc_intent"], "seconds": round(time.time() - t, 1)}
        hist_val.append(row)
        val_log.row([C.TAG, C.utc_now_iso(), fmt(round(epoch, 4)), step, f"{vl:.6f}", f"{vm['macro_f1_category']:.3f}"])
        print(f"[val] epoch={epoch:.4g} step={step} val_loss={vl:.4f} macro_f1={vm['macro_f1_category']:.3f} "
              f"intent~{vm['acc_intent']:.1f}% ({row['seconds']}s, elapsed {elapsed() / 60:.1f} min)", flush=True)
        model.train()
        return row

    def save_ckpt(name):
        d = a.ckpt_dir / name
        model.save_pretrained(d)
        return d

    def progress(step, epoch, status, loss=None):
        C.write_json(a.out_dir / "progress.json", {
            "tag": C.TAG, "status": status, "step": step, "max_steps": max_steps, "epoch": round(epoch, 4),
            "train_loss": loss, "val": hist_val[-1] if hist_val else None,
            "elapsed_s": round(elapsed(), 1), "budget_s": budget_s, "ts_utc": C.utc_now_iso()})

    if a.eval_before:
        evaluate(0.0, 0)

    # ---------- เทรน
    model.train()
    torch.cuda.reset_peak_memory_stats() if cuda else None
    t_train = time.time()
    step, stopped, ckpts = 0, False, {}
    reserve = lambda: max(eval_secs[1:] or eval_secs) + 90 + (30 if not a.dry_run else 0)  # noqa: E731
    for ep in range(a.epochs if not a.dry_run else 10 ** 6):
        order = list(range(len(train_enc)))
        random.Random(C.SEED + ep).shuffle(order)
        micro = chunks([train_enc[i] for i in order], a.micro_batch)
        groups = chunks(micro, a.grad_accum)
        full_epoch = True
        for g in groups:
            if step >= max_steps:
                full_epoch = False
                break
            if elapsed() + reserve() > budget_s:
                stopped, full_epoch = True, False
                print(f"หยุดตามงบเวลา: elapsed {elapsed() / 60:.1f} min + กันไว้ {reserve() / 60:.1f} min", flush=True)
                break
            n_tok = max(1, sum(sum(1 for y in b["labels"][1:] if y != -100) for mb in g for b in mb))
            tot = 0.0
            for mb in g:
                ids, att, lab = (t.to(device) for t in collate(mb, tok.pad_token_id, torch))
                s, _ = loss_sum(model, ids, att, lab, ctx, F)
                (s / n_tok).backward()
                tot += float(s)
            torch.nn.utils.clip_grad_norm_(params, a.max_grad_norm)
            lr_now = sched.get_last_lr()[0]
            opt.step()
            sched.step()
            opt.zero_grad(set_to_none=True)
            step += 1
            epoch_f = step / steps_per_epoch
            loss = tot / n_tok
            hist_train.append({"step": step, "epoch": epoch_f, "loss": loss})
            train_log.row([C.TAG, C.utc_now_iso(), step, f"{epoch_f:.4f}", f"{loss:.6f}", f"{lr_now:.6e}", gpu_mem_mb()])
            if step % 10 == 0 or step == 1:
                print(f"step {step}/{max_steps} epoch {epoch_f:.3f} loss {loss:.4f} lr {lr_now:.2e} "
                      f"mem {gpu_mem_mb()}MB elapsed {elapsed() / 60:.1f} min", flush=True)
                progress(step, epoch_f, "train", loss)
        if not full_epoch:
            break
        name = f"epoch-{ep + 1}"  # จบ 1 epoch เต็ม
        ckpts[name] = (evaluate(float(ep + 1), step), save_ckpt(name))
        if step >= max_steps:
            break
    if step and (not hist_val or hist_val[-1]["step"] != step):  # หยุดกลาง epoch (งบเวลา / max_steps)
        name = f"step-{step}"
        ckpts[name] = (evaluate(round(step / steps_per_epoch, 4), step), save_ckpt(name))
    train_seconds = time.time() - t_train

    # ---------- เลือก checkpoint จาก validation แล้วทำ asset
    if not ckpts:
        raise SystemExit("ไม่มี checkpoint ที่เทรนแล้ว (งบเวลาหมดก่อน step แรก?)")
    best_name, (best_row, best_dir) = max(ckpts.items(), key=lambda kv: (kv[1][0]["val_metric"], -kv[1][0]["val_loss"]))
    adapter_dir = a.out_dir / "weights" / "adapter"
    if adapter_dir.exists():
        shutil.rmtree(adapter_dir)
    adapter_dir.mkdir(parents=True)
    for f in sorted(best_dir.iterdir()):
        if f.is_file() and (f.name.startswith("adapter_") or f.name == "README.md"):
            shutil.copyfile(f, adapter_dir / f.name)
    tar_path = a.out_dir / "weights" / "adapter.tar.gz"
    make_tar(adapter_dir, tar_path)
    print(f"selected {best_name}: val_metric={best_row['val_metric']:.3f} val_loss={best_row['val_loss']:.4f}", flush=True)

    config.update({"selected_checkpoint": best_name, "epochs_completed": round(step / steps_per_epoch, 4),
                   "steps_completed": step, "stopped_by_time_budget": stopped,
                   "train_seconds": round(train_seconds, 1),
                   "peak_gpu_mem_mb": int(torch.cuda.max_memory_reserved(device) / 2**20) if cuda else 0})
    C.write_json(a.out_dir / "train-config.json", config)

    plot_curves(a.out_dir / "curves.png", hist_train, hist_val, best_row, config)

    files = [{"name": tar_path.name, "sha256": C.sha256_file(tar_path), "bytes": tar_path.stat().st_size}]
    card = {
        "tag": C.TAG, "base_model": a.model, "train_seconds": round(train_seconds, 1),
        "best_epoch": best_row["epoch"], "selected_checkpoint": best_name,
        "files": files,
        "adapter_files": [{"name": f"adapter/{f.name}", "sha256": C.sha256_file(f), "bytes": f.stat().st_size}
                          for f in sorted(adapter_dir.iterdir())],
        "method": method, "lora_rank": a.lora_rank, "adapter_name": C.ADAPTER_NAME, "seed": C.SEED,
        "val_loss": round(best_row["val_loss"], 6), "val_metric": best_row["val_metric"],
        "val_metric_name": config["val_metric"], "prompt_sha256": config["prompt_sha256"],
        "serve": f"vllm serve {a.model} --enable-lora --max-lora-rank {a.lora_rank} "
                 f"--lora-modules {C.ADAPTER_NAME}=~/hw/results/train/weights/adapter",
        "wall_seconds": round(elapsed(), 1), "finished_utc": C.utc_now_iso(),
    }
    C.write_json(a.out_dir / "model-card.json", card)
    progress(step, step / steps_per_epoch, "done", hist_train[-1]["loss"] if hist_train else None)
    print(f"DONE in {elapsed() / 60:.1f} min · {tar_path} sha256={files[0]['sha256'][:16]} · "
          f"train-log {len(hist_train)} rows · val-log {len(hist_val)} rows", flush=True)
    if elapsed() > budget_s:
        print(f"WARN: ใช้เวลา {elapsed() / 60:.1f} min เกินงบ {a.time_budget_min} min", flush=True)


def elapsed_since_t0():
    return time.time() - T0


def make_tar(src_dir, tar_path):
    """adapter.tar.gz ที่ sha256 คงที่ (mtime/uid เป็น 0 · เรียงชื่อไฟล์) → แตกได้โฟลเดอร์ adapter/"""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w", format=tarfile.PAX_FORMAT) as tf:
        for f in sorted(Path(src_dir).iterdir()):
            ti = tf.gettarinfo(str(f), arcname=f"adapter/{f.name}")
            ti.mtime, ti.uid, ti.gid, ti.uname, ti.gname, ti.mode = 0, 0, 0, "", "", 0o644
            with open(f, "rb") as fh:
                tf.addfile(ti, fh)
    tmp = Path(str(tar_path) + ".tmp")
    with open(tmp, "wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as gz:
        gz.write(buf.getvalue())
    os.replace(tmp, tar_path)


def plot_curves(path, hist_train, hist_val, best, config):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("WARN: ไม่มี matplotlib · ข้าม curves.png", flush=True)
        return
    SURFACE, INK, INK2, GRID = "#fcfcfb", "#0b0b0b", "#52514e", "#e4e3df"
    S1, S2 = "#2a78d6", "#eb6834"  # categorical slot 1 (train loss) · slot 2 (val loss)
    plt.rcParams.update({"font.size": 10, "axes.edgecolor": GRID, "axes.labelcolor": INK2, "xtick.color": INK2,
                         "ytick.color": INK2, "text.color": INK, "axes.titlecolor": INK})
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12, 4.6), dpi=120, gridspec_kw={"width_ratios": [1.6, 1]})
    fig.patch.set_facecolor(SURFACE)
    for ax in (ax1, ax2):
        ax.set_facecolor(SURFACE)
        ax.grid(True, color=GRID, lw=1, ls="-")
        ax.set_axisbelow(True)
        for s in ("top", "right"):
            ax.spines[s].set_visible(False)

    xs = [h["step"] for h in hist_train]
    ys = [h["loss"] for h in hist_train]
    if xs:
        ax1.plot(xs, ys, color=S1, lw=1, alpha=0.35)
        k = max(1, len(ys) // 50)
        ema, sm = None, []
        for y in ys:
            ema = y if ema is None else ema + (y - ema) / k
            sm.append(ema)
        ax1.plot(xs, sm, color=S1, lw=2, label="train loss (per step, smoothed)")
    vx = [h["step"] for h in hist_val]
    vy = [h["val_loss"] for h in hist_val]
    ax1.plot(vx, vy, color=S2, lw=2, marker="o", ms=8, mec=SURFACE, mew=2, label="val loss (per epoch)")
    for h in hist_val:
        ax1.annotate(f"ep {h['epoch']:g}\n{h['val_loss']:.3f}", (h["step"], h["val_loss"]), textcoords="offset points",
                     xytext=(6, 8), fontsize=8, color=INK2)
    ax1.set_xlabel("optimizer step")
    ax1.set_ylabel("cross-entropy (assistant tokens)")
    ax1.set_title("Loss", loc="left", fontweight="bold")
    ax1.legend(frameon=False, loc="upper right")

    mx = [h["step"] for h in hist_val]
    my = [h["val_metric"] for h in hist_val]
    ax2.plot(mx, my, color=S1, lw=2, marker="o", ms=8, mec=SURFACE, mew=2)
    for h in hist_val:
        ax2.annotate(f"{h['val_metric']:.3f}", (h["step"], h["val_metric"]), textcoords="offset points",
                     xytext=(0, 10), ha="center", fontsize=9, color=INK)
    ax2.scatter([best["step"]], [best["val_metric"]], s=260, facecolors="none", edgecolors=INK, lw=1.5, zorder=5)
    ax2.annotate("selected", (best["step"], best["val_metric"]), textcoords="offset points", xytext=(0, -22),
                 ha="center", fontsize=8, color=INK2)
    ax2.set_ylim(0, 1.05)
    ax2.set_xlabel("optimizer step")
    ax2.set_title("Validation macro-F1 (category)", loc="left", fontweight="bold")

    fig.suptitle(f"{config['base_model']} · {config['method']} r={config['lora_rank']} · "
                 f"{config['n_train']} train / {config['n_val']} val · {C.TAG}", x=0.01, ha="left", fontsize=10, color=INK2)
    fig.tight_layout(rect=(0, 0, 1, 0.95))
    fig.savefig(path, facecolor=SURFACE)
    plt.close(fig)


if __name__ == "__main__":
    main()
