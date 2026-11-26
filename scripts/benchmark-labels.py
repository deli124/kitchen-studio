#!/usr/bin/env python3
"""The rooms a developer printed on each benchmark plan: name, area and where the label stands.

    python3 scripts/benchmark-fetch.py                                        the pictures
    python3 scripts/benchmark-labels.py                                       benchmark/labels.json

Enlarges the pictures (small print is not read otherwise), has macOS read the words on them
(scripts/benchmark-text.swift), and keeps every area with the name printed by it. The labels are
facts about the flats and go into Git; the pictures and the raw words do not. Needs macOS and Pillow.
"""
import json
import re
import subprocess
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BENCH = ROOT / "benchmark"
BIG = BENCH / "out" / "big"
TEXT = BENCH / "out" / "text"

AREA = re.compile(r"(?<![\d.,])(\d{1,3})[.,](\d{1,2})(?![\d.,])")
# What a name says the room is, the first that fits. Written loosely: the reader takes one letter
# for another in small print ("Спольня", "Хопл", "поджИя"), and plans are in Kazakh and Russian.
KINDS = [
    ("outside", r"[лп]од[жк]\w{0,3}я|балко[нм]|террас|веранд|loggia|balcon|terrace"),
    ("kitchenLiving", r"кухня\W{0,3}гостин|гостин\w*\W{0,3}кухн|студи"),
    ("kitchen", r"кухн|варочн|ас\s*б\w{2}ме|асхана|kitchen"),
    ("living", r"гостин|[кқ]она[кқ]|общая комната|жилая комната|living"),
    ("bedroom", r"с[пт][ао][лд]ьн|жатын|детск|балалар|кабинет|bedroom"),
    ("wet", r"ванн?|с/у|c/y|\bсу\b|сан\W*уз|туалет|душ|д[әеа]ре[тг]хан|жуын|wc|bath"),
    ("store", r"гардероб|г/[б6]|кладов|постирочн|киім|closet"),
    ("hall", r"прихож|хо[лп][лaа]|коридор|тамбур|д[әа]л[іi]з|кіре|hall"),
]


def kind_of(name: str) -> str:
    low = name.lower()
    return next((kind for kind, pattern in KINDS if re.search(pattern, low)), "")


def words_of(plan_id: int) -> list[dict]:
    return json.loads((TEXT / f"{plan_id}.json").read_text())


def labels_of(words: list[dict]) -> list[dict]:
    """Every area that has a room's name printed by it. A number with no name is left out: it may
    be a wall's length, a total, or a room whose name was not read."""
    middle = lambda word: (word["x"] + word["w"] / 2, word["y"] + word["h"] / 2)
    areas = []
    for word in words:
        found = AREA.search(word["text"])
        if found:
            area = float(f"{found.group(1)}.{found.group(2)}")
            # What is written on the same line before the number is part of the name.
            areas.append({"at": middle(word), "area": area, "names": [(0.0, word["text"][: found.start()])]})
    for word in words:
        if AREA.search(word["text"]) or not kind_of(word["text"]):
            continue
        x, y = middle(word)
        # A name stands over its number, or beside it on the same line; seldom far from it.
        best, least = None, 0.22
        for area in areas:
            dx, dy = area["at"][0] - x, area["at"][1] - y
            if -0.02 < dy < 0.2 and abs(dx) < 0.12:
                far = abs(dx) * 1.5 + abs(dy)
                if far < least:
                    best, least = area, far
        if best:
            best["names"].append((y, word["text"]))
    out = []
    for area in areas:
        name = " ".join(text.strip() for _, text in sorted(area["names"]) if text.strip())
        kind = kind_of(name)
        if kind and area["area"] >= 0.8:
            out.append(
                {"name": name, "kind": kind, "area": area["area"], "x": round(area["at"][0], 4), "y": round(area["at"][1], 4)}
            )
    return out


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
    labels = {}
    for plan in plans:
        found = labels_of(words_of(plan["id"]))
        inside = sum(label["area"] for label in found if label["kind"] != "outside")
        # Kept only when the rooms read come to the flat: then no room is missing from them and
        # no number was misread, and a plan can be held to them room by room.
        if len(found) >= 3 and 0.78 <= inside / plan["area"] <= 1.06:
            labels[str(plan["id"])] = found
    (BENCH / "labels.json").write_text(json.dumps(labels, ensure_ascii=False, indent=1) + "\n")
    rooms = [label for found in labels.values() for label in found if label["kind"] != "outside"]
    print(f"{len(labels)} of {len(plans)} plans have every room printed and read: {len(rooms)} rooms")


if __name__ == "__main__":
    main()
