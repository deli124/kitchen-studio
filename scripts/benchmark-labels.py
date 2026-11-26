#!/usr/bin/env python3
"""The rooms a developer printed on each benchmark plan: name, area and where the label stands.

    python3 scripts/benchmark-fetch.py                                        the pictures
    python3 scripts/benchmark-labels.py                                       benchmark/labels.json

Enlarges the pictures (small print is not read otherwise), has macOS read the words on them
(scripts/benchmark-text.swift), and keeps every area with the name printed by it. The pairing of
names and areas is the app's own (packages/quote/src/print-words.ts, run by
scripts/benchmark-labels.ts), so the benchmark and the app read a print the same way. The labels
are facts about the flats and go into Git; the pictures and the raw words do not. Needs macOS,
Pillow and bun.
"""
import json
import subprocess
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BENCH = ROOT / "benchmark"
BIG = BENCH / "out" / "big"
TEXT = BENCH / "out" / "text"


def main() -> None:
    plans = json.loads((BENCH / "plans.json").read_text())
    BIG.mkdir(parents=True, exist_ok=True)
    for plan in plans:
        picture = Image.open(BENCH / "plans" / f"{plan['id']}.jpg").convert("RGB")
        times = max(1, min(4, round(3200 / max(picture.size))))
        picture.resize((picture.width * times, picture.height * times), Image.LANCZOS).save(
            BIG / f"{plan['id']}.jpg", quality=92
        )
    subprocess.run(
        ["swift", str(ROOT / "scripts" / "benchmark-text.swift"), str(BIG), str(TEXT)],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    subprocess.run(["bun", str(ROOT / "scripts" / "benchmark-labels.ts")], check=True, cwd=ROOT)


if __name__ == "__main__":
    main()
