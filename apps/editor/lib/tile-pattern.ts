import type { TilePattern } from '@kitchen/quote/tiling'

// How a tile's own photo becomes a floor laid in a pattern. The editor repeats one picture over a
// surface; a bond is made by drawing the photo row over row, each row shifted, into one picture
// that repeats, and a diagonal lay by turning the picture.

/** How far each row of the repeating picture is shifted along, as a share of one piece. */
export function patternRows(pattern: TilePattern): number[] {
  if (pattern === 'brick') return [0, 1 / 2]
  if (pattern === 'third') return [0, 1 / 3, 2 / 3]
  return [0]
}

/** Repeats per metre and the turn of the picture, for a piece of this size in millimetres. */
export function patternPlacement(width: number, height: number, pattern: TilePattern) {
  return {
    repeatX: 1000 / width,
    repeatY: 1000 / (height * patternRows(pattern).length),
    rotation: pattern === 'diagonal' ? Math.PI / 4 : 0,
  }
}

/** Where the photo is drawn in a picture `rows` pieces high: each row twice, so it wraps round. */
export function patternDraws(pattern: TilePattern): { x: number; row: number }[] {
  return patternRows(pattern).flatMap((shift, row) =>
    shift === 0
      ? [{ x: 0, row }]
      : [
          { x: shift, row },
          { x: shift - 1, row },
        ],
  )
}

const made = new Map<string, Promise<string | null>>()

/**
 * The photo drawn into a picture that repeats as the pattern, as an address the editor can load.
 * Null for a pattern that needs no picture of its own, and when the photo cannot be read. Made
 * once for each photo and pattern.
 */
export function patternPicture(photoUrl: string, pattern: TilePattern): Promise<string | null> {
  const rows = patternRows(pattern).length
  if (rows === 1) return Promise.resolve(null)
  const key = `${pattern} ${photoUrl}`
  let picture = made.get(key)
  if (!picture) {
    picture = draw(photoUrl, pattern).catch(() => null)
    made.set(key, picture)
  }
  return picture
}

async function draw(photoUrl: string, pattern: TilePattern): Promise<string | null> {
  const photo = new Image()
  photo.decoding = 'async'
  photo.src = photoUrl
  await photo.decode()
  // Sharp enough to read on a floor, small enough for a weak graphics card.
  const scale = Math.min(1, 768 / Math.max(photo.naturalWidth, photo.naturalHeight))
  const w = Math.max(8, Math.round(photo.naturalWidth * scale))
  const h = Math.max(8, Math.round(photo.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h * patternRows(pattern).length
  const context = canvas.getContext('2d')
  if (!context) return null
  for (const { x, row } of patternDraws(pattern))
    context.drawImage(photo, Math.round(x * w), row * h, w, h)
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9))
  return blob ? URL.createObjectURL(blob) : null
}
