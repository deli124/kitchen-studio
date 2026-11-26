import type { LabelKind, PrintedLabel } from './plan-labels'

// From the words read off a plan's picture to the rooms printed on it: every area with the name
// printed by it. Whatever reads the words (the browser's own reader in the app, the system's in the
// benchmark) gives them in one shape, and they are paired here, the same way everywhere.

/** A line of text read off a picture: where it stands is in parts of the picture's width and height. */
export type PrintWord = { text: string; x: number; y: number; w: number; h: number }
/** A room printed on a plan, with the name as read. */
export type ReadLabel = PrintedLabel & { name: string }

const AREA = /(?<![\d.,])(\d{1,3})[.,](\d{1,2})(?![\d.,])/
// A letter or digit of any script: what \w is in the patterns below, and \b is its edge.
const W = '[\\p{L}\\p{N}_]'
const NW = '[^\\p{L}\\p{N}_]'
// What a name says the room is, the first that fits. Written loosely: a reader takes one letter for
// another in small print ("Спольня", "Хопл", "поджИя"), and plans are in Kazakh and Russian.
const KINDS: [LabelKind, RegExp][] = (
  [
    ['outside', `[лп]од[жк]${W}{0,3}я|балко[нм]|террас|веранд|loggia|balcon|terrace`],
    ['kitchenLiving', `кухня${NW}{0,3}гостин|гостин${W}*${NW}{0,3}кухн|студи`],
    ['kitchen', `кухн|варочн|ас\\s*б${W}{2}ме|асхана|kitchen`],
    ['living', 'гостин|[кқ]она[кқ]|общая комната|жилая комната|living'],
    ['bedroom', 'с[пт][ао][лд]ьн|жатын|детск|балалар|кабинет|bedroom'],
    [
      'wet',
      `ванн?|с/у|c/y|(?<!${W})су(?!${W})|сан${NW}*уз|туалет|душ|д[әеа]ре[тг]хан|жуын|wc|bath`,
    ],
    ['store', 'гардероб|г/[б6]|кладов|постирочн|киім|closet'],
    ['hall', 'прихож|хо[лп][лaа]|коридор|тамбур|д[әа]л[іi]з|кіре|hall'],
  ] as const
).map(([kind, pattern]) => [kind, new RegExp(pattern, 'u')])

/** What a printed name says the room is; '' when it says nothing known. */
export function printKind(name: string): LabelKind | '' {
  const low = name.toLowerCase()
  return KINDS.find(([, pattern]) => pattern.test(low))?.[0] ?? ''
}

// Rounded as the benchmark's labels always were (Python's round): from the number's exact value,
// since n * 10000 is not exact, and a value exactly half way to the even digit.
const round = (n: number) => {
  const exact = n.toFixed(30)
  if (!/^\d+\.\d{4}50*$/.test(exact)) return Number(n.toFixed(4))
  const down = Number(exact.slice(0, exact.indexOf('.') + 5))
  const last = Number(exact[exact.indexOf('.') + 4])
  return last % 2 === 0 ? down : Number((down + 0.0001).toFixed(4))
}

/**
 * Every area that has a room's name printed by it. A number with no name is left out: it may be a
 * wall's length, a total, or a room whose name was not read. A name stands over its number or
 * beside it on the same line, seldom far from it; what is written before a number on its own line
 * is part of the name too.
 */
export function printWords(words: PrintWord[]): ReadLabel[] {
  const middle = (word: PrintWord): [number, number] => [word.x + word.w / 2, word.y + word.h / 2]
  const areas: { at: [number, number]; area: number; names: [number, string][] }[] = []
  for (const word of words) {
    const found = AREA.exec(word.text)
    if (!found) continue
    areas.push({
      at: middle(word),
      area: Number(`${found[1]}.${found[2]}`),
      names: [[0, word.text.slice(0, found.index)]],
    })
  }
  for (const word of words) {
    if (AREA.test(word.text) || !printKind(word.text)) continue
    const [x, y] = middle(word)
    let best: (typeof areas)[number] | null = null
    let least = 0.22
    for (const area of areas) {
      const dx = area.at[0] - x
      const dy = area.at[1] - y
      if (dy > -0.02 && dy < 0.2 && Math.abs(dx) < 0.12) {
        const far = Math.abs(dx) * 1.5 + Math.abs(dy)
        if (far < least) {
          best = area
          least = far
        }
      }
    }
    best?.names.push([y, word.text])
  }
  const out: ReadLabel[] = []
  for (const area of areas) {
    const name = [...area.names]
      .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
      .map(([, text]) => text.trim())
      .filter(Boolean)
      .join(' ')
    const kind = printKind(name)
    if (kind && area.area >= 0.8)
      out.push({ name, kind, area: area.area, x: round(area.at[0]), y: round(area.at[1]) })
  }
  return out
}

/**
 * Whether the rooms read come to the flat of `area` square metres: then none is missing and no
 * number was misread, and a plan can be held to them room by room (the benchmark's rule).
 */
export const printCoversFlat = (labels: ReadLabel[], area: number) => {
  const inside = labels.reduce((sum, label) => sum + (label.kind === 'outside' ? 0 : label.area), 0)
  return labels.length >= 3 && inside / area >= 0.78 && inside / area <= 1.06
}
