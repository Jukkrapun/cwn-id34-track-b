#!/usr/bin/env python3
"""M1 · แบ่งข้อมูล Bitext เป็นชุดเทรน 8,000 แถวและ validation 800 แถว (ช่วง phase = setup)

กติกา (โจทย์หัวข้อ 2) · i = เลขแถวของ split `train` (เริ่มที่ 0, 26,872 แถว)
  i mod 10 = 0–7 → กองเทรน (21,498)   i mod 10 = 8 → กอง validation (2,687)   i mod 10 = 9 → ห้ามใช้
  ชุดเทรน    = sorted(random.Random(SEED).sample(กองเทรน, 8000))
  validation = sorted(random.Random(SEED).sample(กอง validation, 800))
เลขแถวคำนวณจาก SEED และจำนวนแถวอย่างเดียว · โค้ดอ่านเนื้อหาเฉพาะแถวที่เลือกด้วย ds.select(...)
แถว i mod 10 = 9 ไม่ถูก select ไม่ถูกแปลงเป็น Python และไม่ถูกเขียนลงไฟล์ใด

เขียน (ขณะรัน)
  <out_dir>/split.json · DATA-CARD.md · prompt.md       (ค่าเริ่มต้น ~/hw/results/train/)
  <data_dir>/train.jsonl · val.jsonl                     (ค่าเริ่มต้น ~/hw/data/ · ไม่ commit)

ใช้
  python3 prepare_data.py                       # ของจริง (ต้องมี pip install datasets)
  python3 prepare_data.py --download-model      # + ดาวน์โหลด Qwen3-4B-Instruct-2507 ลง HF cache ไว้ก่อนช่วง train
  python3 prepare_data.py --dry-run             # 32 + 32 แถว เขียนลง ~/hw/dryrun/
  python3 prepare_data.py --dry-run --synthetic # ไม่ใช้เน็ต: ข้อความปลอม แต่เลขแถวเป็นสูตรจริง
"""
import argparse
import json
import random
import shutil
import statistics
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common as C  # noqa: E402

DRY_ROWS = 32


def split_indices(n_rows=C.N_ROWS, seed=C.SEED):
    train_pool = [i for i in range(n_rows) if i % 10 <= 7]
    val_pool = [i for i in range(n_rows) if i % 10 == 8]
    train_idx = sorted(random.Random(seed).sample(train_pool, C.N_TRAIN))
    val_idx = sorted(random.Random(seed).sample(val_pool, C.N_VAL))
    return train_pool, val_pool, train_idx, val_idx


def dry_subset(idx):
    """32 แถวกระจายทั้งไฟล์ (ไฟล์เรียงตาม intent จึงได้หลายเจตนา)"""
    step = max(1, len(idx) // DRY_ROWS)
    return idx[::step][:DRY_ROWS]


def load_rows_hf(indices, revision):
    from datasets import load_dataset
    ds = load_dataset(C.DATASET_ID, split="train", revision=revision)
    if len(ds) != C.N_ROWS:
        raise SystemExit(f"split train มี {len(ds)} แถว ไม่ใช่ {C.N_ROWS} ตามโจทย์ · ตรวจ revision")
    rows = ds.select(indices).to_list()          # อ่านเฉพาะแถวที่เลือก
    return rows, getattr(ds, "_fingerprint", None)


def load_rows_synthetic(indices):
    """ข้อมูลปลอมสำหรับซ้อมแบบไม่มีเน็ต: เรียงตาม intent เป็นช่วงต่อเนื่องเหมือนไฟล์จริง"""
    intents = sorted(C.INTENT_TO_CATEGORY)
    block = C.N_ROWS / len(intents)
    rows = []
    for i in indices:
        intent = intents[min(int(i // block), len(intents) - 1)]
        rows.append({"flags": "B", "instruction": f"synthetic message {i}: help with {intent.replace('_', ' ')} for {{{{Order Number}}}}",
                     "category": C.INTENT_TO_CATEGORY[intent], "intent": intent,
                     "response": f"Synthetic reply for row {i}. " + "We are here to help you with your request. " * 10})
    return rows


def to_records(indices, rows):
    out = []
    for i, r in zip(indices, rows):
        C.check_row_index(i)
        cat, intent = r["category"].strip(), r["intent"].strip()
        if cat not in C.CATEGORIES or C.INTENT_TO_CATEGORY.get(intent) != cat:
            raise SystemExit(f"แถว {i}: category/intent ไม่ตรงตารางโจทย์ ({cat!r}, {intent!r})")
        text = r["instruction"].strip()
        if not text:
            raise SystemExit(f"แถว {i}: instruction ว่าง")
        out.append({"id": str(i), "row": i, "instruction": r["instruction"], "category": cat, "intent": intent,
                    "reply": C.make_reply(r["response"]), "response_chars": len(r["response"].strip()),
                    "flags": r.get("flags")})
    return out


def check_intent_blocks(records, label):
    """ไฟล์เรียงตาม intent → เมื่อเรียงตามเลขแถว แต่ละ intent ต้องเป็นช่วงต่อเนื่องเดียว (ยืนยันว่าเลขแถวตรงกับไฟล์)"""
    seq = [r["intent"] for r in records]
    changes = sum(1 for a, b in zip(seq, seq[1:]) if a != b)
    if changes != len(set(seq)) - 1:
        raise SystemExit(f"{label}: intent ไม่เป็นช่วงต่อเนื่อง ({changes} จุดเปลี่ยน) · ลำดับแถวไม่ตรงกับไฟล์")


def write_jsonl(path, records):
    with open(path, "w", encoding="utf-8") as f:
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def stats(xs):
    return f"{min(xs)} / {statistics.median(xs):g} / {statistics.mean(xs):.1f} / {max(xs)}" if xs else "-"


def data_card(train, val, meta):
    tc, vc = Counter(r["category"] for r in train), Counter(r["category"] for r in val)
    ti, vi = Counter(r["intent"] for r in train), Counter(r["intent"] for r in val)
    nt, nv = len(train), len(val)
    sha_t = {C.sha256_text(r["instruction"].strip()) for r in train}
    sha_v = {C.sha256_text(r["instruction"].strip()) for r in val}
    L = []
    w = L.append
    w(f"# DATA-CARD · SupportTriage (`{C.TAG}`)\n")
    if meta["dry_run"]:
        w(f"> **DRY RUN** ({meta['source']}) · {nt} + {nv} แถว · ไม่ใช่ชุดข้อมูลที่ใช้ส่งงาน\n")
    w("## ที่มา\n")
    w("| เรื่อง | ค่า |\n|---|---|")
    w(f"| Dataset | [`{C.DATASET_ID}`](https://huggingface.co/datasets/{C.DATASET_ID}) · split `train` |")
    w(f"| revision | `{meta['revision']}` |")
    w(f"| จำนวนแถวทั้ง split | {meta['n_rows']:,} |")
    w(f"| คอลัมน์ที่ใช้ | `instruction` → ข้อความลูกค้า · `category` · `intent` · `response` → `reply` (ตัดเหลือ ≤ {C.REPLY_MAX_CHARS} ตัวอักษรแรก) |")
    w(f"| สัญญาอนุญาต | **{C.DATASET_LICENSE}** (Community Data License Agreement – Sharing 1.0 · ระบุใน metadata `license: cdla-sharing-1.0` ของหน้า Dataset · ข้อความสัญญา https://cdla.dev/sharing-1-0/) |")
    w(f"| ผู้สร้าง | Bitext (ข้อมูลสังเคราะห์แบบผสม hybrid synthetic สำหรับ customer support ภาษาอังกฤษ) |")
    w(f"| วันที่สร้างไฟล์นี้ | {meta['created_utc']} |\n")
    w("**เงื่อนไขของสัญญาที่เกี่ยวกับงานนี้:** ใช้ แก้ไข และเทรนโมเดลได้ · ถ้าเผยแพร่ข้อมูล (ทั้งต้นฉบับหรือที่แก้ไข เช่น `train.jsonl`) "
      "ต้องเผยแพร่ภายใต้ CDLA-Sharing-1.0 และแนบข้อความสัญญา · สัญญาไม่บังคับเงื่อนไขกับ \"Results\" (ผลจากการวิเคราะห์หรือเทรน เช่น LoRA adapter และไฟล์ predictions) "
      "· repository นี้จึง **ไม่ commit** ข้อความของ Dataset (`train.jsonl` · `val.jsonl` อยู่ที่ `~/hw/data/`) commit เฉพาะเลขแถวและ sha256 ใน `split.json`\n")
    w("## การแบ่ง (โจทย์หัวข้อ 2)\n")
    w("| กอง | เงื่อนไข | จำนวนแถว | ที่เลือก |\n|---|---|---|---|")
    w(f"| กองเทรน | i mod 10 = 0–7 | {meta['train_pool']:,} | **{nt:,}** = `sorted(random.Random({C.SEED}).sample(กองเทรน, {C.N_TRAIN}))` |")
    w(f"| กอง validation | i mod 10 = 8 | {meta['val_pool']:,} | **{nv:,}** = `sorted(random.Random({C.SEED}).sample(กอง validation, {C.N_VAL}))` |")
    w(f"| ห้ามใช้ | i mod 10 = 9 | {meta['forbidden']:,} | 0 · ไม่ถูก select ไม่ถูกอ่าน ไม่ใช้เทรน เลือก checkpoint หรือปรับ prompt |\n")
    w(f"- `SEED` = int(sha256(nonce)[:8], 16) = **{C.SEED}** · i เริ่มที่ 0 ตามลำดับของ split `train`")
    w("- `split.json`: `train` และ `val` เป็นรายการ `{\"id\", \"sha256\"}` · `id` = เลขแถว i (string) · `sha256` = sha256 ของ `instruction` (UTF-8) หลังตัดช่องว่างหัวท้าย")
    w("- ตรวจลำดับแถว: เมื่อเรียงตามเลขแถว แต่ละ `intent` เป็นช่วงต่อเนื่องเดียว (ไฟล์ต้นฉบับเรียงตาม `intent`) → ผ่าน\n")
    w("## จำนวนแยกตามหมวด\n")
    w("| `category` | train | % | validation | % |\n|---|---:|---:|---:|---:|")
    for c in C.CATEGORIES:
        w(f"| `{c}` | {tc[c]:,} | {100 * tc[c] / nt:.1f} | {vc[c]:,} | {100 * vc[c] / nv:.1f} |")
    w(f"| **รวม** | **{nt:,}** | 100.0 | **{nv:,}** | 100.0 |\n")
    w("## จำนวนแยกตามเจตนา\n")
    w("| `category` | `intent` | train | validation |\n|---|---|---:|---:|")
    for c, ints in C.CATEGORIES.items():
        for i in ints:
            w(f"| `{c}` | `{i}` | {ti[i]:,} | {vi[i]:,} |")
    w(f"| | **รวม 27 เจตนา** | **{sum(ti.values()):,}** | **{sum(vi.values()):,}** |\n")
    w("## ความยาว (ตัวอักษร · min / median / mean / max)\n")
    w("| ช่อง | train | validation |\n|---|---|---|")
    w(f"| `instruction` | {stats([len(r['instruction'].strip()) for r in train])} | {stats([len(r['instruction'].strip()) for r in val])} |")
    w(f"| `response` เดิม | {stats([r['response_chars'] for r in train])} | {stats([r['response_chars'] for r in val])} |")
    w(f"| `reply` (หลังตัด) | {stats([len(r['reply']) for r in train])} | {stats([len(r['reply']) for r in val])} |")
    cut_t = sum(r["response_chars"] > C.REPLY_MAX_CHARS for r in train)
    cut_v = sum(r["response_chars"] > C.REPLY_MAX_CHARS for r in val)
    w(f"| `response` ที่ถูกตัด | {cut_t:,} ({100 * cut_t / nt:.1f}%) | {cut_v:,} ({100 * cut_v / nv:.1f}%) |\n")
    w("## ข้อสังเกต\n")
    ph_t = sum("{{" in r["instruction"] for r in train)
    ph_v = sum("{{" in r["instruction"] for r in val)
    w(f"- ข้อความที่มีตัวแทนค่า เช่น `{{{{Order Number}}}}`: train {ph_t:,} · validation {ph_v:,} · ใช้ตามที่เป็น ไม่แทนค่า")
    w(f"- ข้อความไม่ซ้ำ (sha256): train {len(sha_t):,} จาก {nt:,} · validation {len(sha_v):,} จาก {nv:,} · ซ้ำข้ามชุด train ∩ validation {len(sha_t & sha_v):,} ข้อความ")
    w("- ข้อความมีคำสะกดผิดตามต้นฉบับ (ตั้งใจให้เหมือนลูกค้าจริง) · ไม่แก้")
    w("- ชุดวัดผลลับ 200 ข้อความมาจากแถว i mod 10 = 9 · ไม่มีในไฟล์ใดของงานนี้\n")
    w("## ไฟล์\n")
    w("| ไฟล์ | แถว | sha256 |\n|---|---:|---|")
    for name, n, h in meta["files"]:
        w(f"| `{name}` | {n:,} | `{h}` |")
    return "\n".join(L) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out_dir", default=None, help="ค่าเริ่มต้น ~/hw/results/train (dry-run: ~/hw/dryrun/train)")
    ap.add_argument("--data_dir", default=None, help="ค่าเริ่มต้น ~/hw/data (dry-run: ~/hw/dryrun/data)")
    ap.add_argument("--revision", default=C.DATASET_REVISION)
    ap.add_argument("--dry-run", action="store_true", help=f"{DRY_ROWS} แถวต่อชุด เขียนลง ~/hw/dryrun/")
    ap.add_argument("--synthetic", action="store_true", help="ใช้ข้อความปลอม (ต้องคู่กับ --dry-run)")
    ap.add_argument("--download-model", action="store_true", help=f"snapshot_download {C.BASE_MODEL} ลง HF cache")
    a = ap.parse_args()
    if a.synthetic and not a.dry_run:
        ap.error("--synthetic ใช้ได้กับ --dry-run เท่านั้น")

    out_dir = Path(a.out_dir or (C.DRYRUN_DIR / "train" if a.dry_run else C.RESULTS_TRAIN)).expanduser()
    data_dir = Path(a.data_dir or (C.DRYRUN_DIR / "data" if a.dry_run else C.DATA_DIR)).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    data_dir.mkdir(parents=True, exist_ok=True)

    system_prompt = C.load_system_prompt()
    train_pool, val_pool, train_idx, val_idx = split_indices()
    assert (len(train_pool), len(val_pool)) == (21498, 2687), (len(train_pool), len(val_pool))
    if a.dry_run:
        train_idx, val_idx = dry_subset(train_idx), dry_subset(val_idx)
    for i in train_idx + val_idx:
        C.check_row_index(i)
    assert not set(train_idx) & set(val_idx)
    print(f"SEED={C.SEED} train_pool={len(train_pool)} val_pool={len(val_pool)} "
          f"train={len(train_idx)} val={len(val_idx)}", flush=True)

    if a.synthetic:
        source, fp = "synthetic", None
        rows = load_rows_synthetic(train_idx + val_idx)
    else:
        source = f"{C.DATASET_ID}@{a.revision}"
        rows, fp = load_rows_hf(train_idx + val_idx, a.revision)
    train = to_records(train_idx, rows[:len(train_idx)])
    val = to_records(val_idx, rows[len(train_idx):])
    if not a.dry_run:
        check_intent_blocks(train, "train")
        check_intent_blocks(val, "val")

    write_jsonl(data_dir / "train.jsonl", train)
    write_jsonl(data_dir / "val.jsonl", val)
    split = {
        "tag": C.TAG, "dataset": C.DATASET_ID, "revision": a.revision, "split": "train",
        "n_rows": C.N_ROWS, "seed": C.SEED, "dry_run": a.dry_run, "source": source,
        "rule": "i mod 10 = 0-7 train pool, 8 validation pool, 9 forbidden; "
                "sorted(random.Random(SEED).sample(pool, n)); id = row index i; "
                "sha256 = sha256(instruction.strip() UTF-8)",
        "train": [{"id": r["id"], "sha256": C.sha256_text(r["instruction"].strip())} for r in train],
        "val": [{"id": r["id"], "sha256": C.sha256_text(r["instruction"].strip())} for r in val],
    }
    C.write_json(out_dir / "split.json", split)
    shutil.copyfile(C.PROMPT_MD, out_dir / "prompt.md")

    meta = {"dry_run": a.dry_run, "source": source, "revision": a.revision, "n_rows": C.N_ROWS,
            "train_pool": len(train_pool), "val_pool": len(val_pool), "forbidden": C.N_ROWS - len(train_pool) - len(val_pool),
            "created_utc": C.utc_now_iso(),
            "files": [("split.json", len(train) + len(val), C.sha256_file(out_dir / "split.json")),
                      ("prompt.md", 1, C.sha256_file(out_dir / "prompt.md")),
                      (f"{data_dir}/train.jsonl (ไม่ commit)", len(train), C.sha256_file(data_dir / "train.jsonl")),
                      (f"{data_dir}/val.jsonl (ไม่ commit)", len(val), C.sha256_file(data_dir / "val.jsonl"))]}
    (out_dir / "DATA-CARD.md").write_text(data_card(train, val, meta), encoding="utf-8")
    print(f"wrote {out_dir}/split.json · DATA-CARD.md · prompt.md (prompt sha256 {C.sha256_text(system_prompt)[:12]})")
    print(f"wrote {data_dir}/train.jsonl ({len(train)}) · val.jsonl ({len(val)}) · fingerprint={fp}")

    if a.download_model:
        from huggingface_hub import snapshot_download
        path = snapshot_download(C.BASE_MODEL)
        print(f"model ready: {path}")


if __name__ == "__main__":
    main()
