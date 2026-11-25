/** Reads the first sheet of an .xlsx file as text. Only what a price list needs: values, no styles. */

const MAX_UNPACKED = 20 * 1024 * 1024

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    // A small file can claim to hold a huge one.
    if (size > MAX_UNPACKED) {
      await reader.cancel()
      throw new Error('too_big')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

async function unzip(bytes: Uint8Array): Promise<(name: RegExp) => Promise<string | null>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.byteLength - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('not_xlsx')
  const entries: { name: string; method: number; size: number; offset: number }[] = []
  let at = view.getUint32(end + 16, true)
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('not_xlsx')
    const name = view.getUint16(at + 28, true)
    entries.push({
      name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)),
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      offset: view.getUint32(at + 42, true),
    })
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return async (wanted) => {
    const entry = entries
      .filter((e) => wanted.test(e.name))
      .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))[0]
    if (!entry) return null
    const from =
      entry.offset +
      30 +
      view.getUint16(entry.offset + 26, true) +
      view.getUint16(entry.offset + 28, true)
    const packed = bytes.subarray(from, from + entry.size)
    if (entry.method !== 0 && entry.method !== 8) throw new Error('not_xlsx')
    return new TextDecoder().decode(entry.method === 8 ? await inflate(packed) : packed)
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
    hex
      ? String.fromCodePoint(Number.parseInt(hex, 16))
      : dec
        ? String.fromCodePoint(Number(dec))
        : (ENTITIES[name] ?? all),
  )
/** Text of a string, which may be cut into runs with their own formatting. */
const textOf = (xml: string) =>
  [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)]
    .map((m) => decode(m[1]!))
    .join('')

const column = (ref: string) => {
  let n = 0
  for (const letter of ref) n = n * 26 + letter.charCodeAt(0) - 64
  return n - 1
}

export async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const file = await unzip(bytes)
  const sheet = await file(/^xl\/worksheets\/[^/]+\.xml$/)
  if (sheet === null) throw new Error('not_xlsx')
  const strings = [
    ...((await file(/^xl\/sharedStrings\.xml$/)) ?? '').matchAll(
      /<(?:\w+:)?si(?:\s[^>]*)?>(.*?)<\/(?:\w+:)?si>/gs,
    ),
  ].map((m) => textOf(m[1]!))
  const rows: string[][] = []
  for (const [, row] of sheet.matchAll(/<(?:\w+:)?row(?:\s[^>]*)?>(.*?)<\/(?:\w+:)?row>/gs)) {
    const cells: string[] = []
    for (const [, attributes, body] of row!.matchAll(
      /<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>(.*?)<\/(?:\w+:)?c>)/gs,
    )) {
      const ref = /\sr="([A-Z]+)\d+"/.exec(attributes ?? '')?.[1]
      const type = /\st="(\w+)"/.exec(attributes ?? '')?.[1]
      const value = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(body ?? '')?.[1]
      const at = ref ? column(ref) : cells.length
      if (at > 60) continue
      while (cells.length < at) cells.push('')
      cells[at] =
        type === 's'
          ? (strings[Number(value)] ?? '')
          : type === 'inlineStr'
            ? textOf(body ?? '')
            : decode(value ?? '')
    }
    rows.push(cells)
  }
  return rows
}
