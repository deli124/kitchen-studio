# Benchmark: 48 floor plans from developers' catalogues

Run on 2026-11-26. A plan is a picture; what it should come to is what the catalogue says of the flat.

| stage | passed |
|---|---|
| walls read off the picture (4 or more) | 46 / 48 (96%) |
| rooms found between them (as many as such a flat has) | 6 / 48 (13%) |
| the flat comes out at its size (within a quarter) | 1 / 48 (2%) |
| rooms furnished and priced | 3 / 48 (6%) |
| **all of it, nothing done by hand** | **1 / 48 (2%)** |

- 1 room: all of it 0 / 12 (0%)
- 2 rooms: all of it 0 / 16 (0%)
- 3 rooms: all of it 1 / 12 (8%)
- 4 rooms: all of it 0 / 8 (0%)

## What this says

The baseline, before any work on reading real plans. The walls of a developer's picture are found
in part almost always, and almost never well enough to close the rooms: these pictures are in
colour, with furniture drawn in, walls in every style, and the reader was written for clean black
drawings. The scale is guessed from the flat's stated area and the extent of the drawing, which is
itself rough. Every number here is a thing the roadmap's first stage has to move.

Since then the benchmark has a second, stricter test, and the numbers that count are its: the
rooms a developer printed on a plan (name and area, read off the picture by
`scripts/benchmark-labels.py` into `benchmark/labels.json`) are looked for one by one. The first
test above passes a flat whose rooms come to the right count and size, and three rooms read as
one large one can do that. Where both are run, the roadmap goes by the room-by-room one.

The per-plan table is in `benchmark/out/result.md` after a run; the pictures are fetched by
`scripts/benchmark-fetch.py` and are not kept in the repository.
