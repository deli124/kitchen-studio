import type { PrintedLabel } from '@kitchen/quote/plan-labels'

// What a plan picture is sent as to have its print read, and what comes back. Shared by the
// browser, which makes the picture, and the server, which will not pay for a larger one.

/** The reading model takes a picture this long at most, and no more than this many 28-pixel patches. */
const LONG_EDGE = 2576
const PATCHES = 4784
const PATCH = 28

export const MAX_PRINT_BYTES = 4 * 1024 * 1024
export type PlanPrint = { labels: (PrintedLabel & { name: string })[] }

export const fitsReading = (width: number, height: number) =>
  width >= 64 &&
  height >= 64 &&
  Math.max(width, height) <= LONG_EDGE &&
  Math.ceil(width / PATCH) * Math.ceil(height / PATCH) <= PATCHES

/**
 * The size a picture is sent at: as large as the model reads without making it smaller itself, so
 * that small print is as legible as it can be and places come back in the picture's own pixels. A
 * small picture is enlarged, but not past three times: beyond that nothing is gained.
 */
export function readingSize(width: number, height: number): { width: number; height: number } {
  let scale = Math.min(3, LONG_EDGE / Math.max(width, height))
  for (;;) {
    const sized = {
      width: Math.max(64, Math.floor(width * scale)),
      height: Math.max(64, Math.floor(height * scale)),
    }
    if (fitsReading(sized.width, sized.height) || scale < 0.05) return sized
    scale *= 0.98
  }
}
