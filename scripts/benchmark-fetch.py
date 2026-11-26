#!/usr/bin/env python3
"""Fetches the benchmark's floor plans: the pictures developers publish, with what they say of each flat.

    python3 scripts/benchmark-fetch.py

Reads benchmark/sources.json (catalogue pages and the flats wanted on each), writes
benchmark/plans.json (what the catalogue says: rooms, area, where the picture is) and the pictures
into benchmark/plans/, which is not kept in the repository. A flat no longer in the catalogue is
reported and left out. Asks slowly: one page or picture at a time, with a pause.
"""
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "benchmark"
AGENT = "Mozilla/5.0 (floor plan benchmark; fetches a few public pages slowly)"


def get(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request, timeout=30) as answer:
        return answer.read()


def main() -> int:
    sources = json.loads((ROOT / "sources.json").read_text())
    pictures = ROOT / "plans"
    pictures.mkdir(exist_ok=True)
    plans, gone = [], []
    for page, wanted in sources["pages"].items():
        url = sources["site"] + page + "/"
        try:
            html = get(url).decode("utf-8", "replace")
            found = re.search(r"window\.data = (\{.*?\});\s*</script>", html, re.S)
            complex_ = json.loads(found.group(1))["complex"]
        except Exception as problem:  # the page moved, or is not what it was
            print(f"  {page}: {problem}")
            gone += wanted
            continue
        by_id = {layout["id"]: layout for layout in complex_.get("layouts", [])}
        for flat in wanted:
            layout = by_id.get(flat)
            if not layout:
                gone.append(flat)
                continue
            small = layout.get("mainPhoto2x") or layout.get("mainPhotoLarge") or ""
            picture = re.sub(r"-\d+x\d+\.", "-full.", small)
            target = pictures / f"{flat}.jpg"
            if not target.exists():
                time.sleep(0.6)
                try:
                    target.write_bytes(get(picture))
                except Exception:
                    picture = re.sub(r"-\d+x\d+\.", "-750x470.", small)
                    target.write_bytes(get(picture))
            plans.append(
                {
                    "id": flat,
                    "city": page.split("/")[0].replace("nur-sultan", "astana"),
                    "complex": complex_.get("name", ""),
                    "page": url,
                    "rooms": layout.get("rooms"),
                    "area": layout.get("square"),
                    "picture": picture,
                }
            )
        time.sleep(0.8)
        print(f"  {page}: {sum(1 for p in plans if p['page'] == url)} of {len(wanted)}")
    (ROOT / "plans.json").write_text(json.dumps(plans, ensure_ascii=False, indent=1) + "\n")
    print(f"{len(plans)} plans, {len(gone)} no longer there: {gone}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
