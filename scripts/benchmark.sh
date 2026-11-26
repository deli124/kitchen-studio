#!/usr/bin/env bash
# The benchmark: the automatic design run over real floor plans, and how far each got.
#
#   python3 scripts/benchmark-fetch.py     once, to fetch the plans (benchmark/plans/, not in Git)
#   bash scripts/benchmark.sh              the table: benchmark/out/result.md
#   BENCH_OCR=1 bash scripts/benchmark.sh  the print read by the app's own reader, not taken from the answers
#
# Needs Python with Pillow for reading the pictures.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/.tools/node_modules/.bin:$PWD/node_modules/.bin:$PATH"
[ -f benchmark/plans.json ] && [ -d benchmark/plans ] || { echo "No plans. Run: python3 scripts/benchmark-fetch.py"; exit 1; }
mkdir -p benchmark/out/gray
python3 - <<'PY'
import json, os, struct
from pathlib import Path
from PIL import Image
root = Path("benchmark")
for plan in json.loads((root / "plans.json").read_text()):
    picture = Image.open(root / "plans" / f"{plan['id']}.jpg").convert("L")
    # Twice the size: the walls of a small picture are only a few dots thick.
    picture = picture.resize((picture.width * 2, picture.height * 2), Image.LANCZOS)
    (root / "out" / "gray" / f"{plan['id']}.bin").write_bytes(
        struct.pack("<HH", picture.width, picture.height) + picture.tobytes()
    )
    if os.environ.get("BENCH_OCR"):
        # The picture as the browser has it, for the app's reader of the print.
        (root / "out" / "rgba").mkdir(exist_ok=True)
        whole = Image.open(root / "plans" / f"{plan['id']}.jpg").convert("RGBA")
        (root / "out" / "rgba" / f"{plan['id']}.bin").write_bytes(
            struct.pack("<HH", whole.width, whole.height) + whole.tobytes()
        )
PY
if [ -n "${BENCH_OCR:-}" ]; then
  bun scripts/benchmark-ocr.ts
  export BENCH_LABELS_IN="$PWD/benchmark/out/ocr/labels.json"
fi
cd packages/quote && bun ../../scripts/benchmark.ts 2>&1 | grep -vE "^\s+at |Failed to load material|^$"
