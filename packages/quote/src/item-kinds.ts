// What kind of thing a catalogue entry is — a bed, a sofa, a lamp — so that "replace" offers only
// things of the same kind. The catalogue's own category is too broad (beds, sofas and rugs are all
// "furniture"), and a supplier's product has only a free-text name in any of our languages, so the
// kind is read from the id and the names. The first rule that matches wins: lamps before tables
// ("table lamp"), bedside tables before beds. A kind may have more than one rule.

export type KindSource = {
  id: string
  name: string
  names?: Partial<Record<string, string>>
  category?: string
  attachTo?: string
  tool?: string
}

const RULES: [kind: string, pattern: RegExp][] = [
  ['lamp', /lamp|light|chandelier|ламп|светильник|люстр|шам|жарық|灯/],
  ['bedside', /night ?stand|bedside|прикроват|тумбоч|床头柜/],
  // An office chair is a chair whatever its names say ("рабочее кресло").
  ['chair', /office chair|рабочее кресло|кеңсе кресло|办公椅/],
  // Before sofas: an armchair is "单人沙发" in Chinese.
  ['armchair', /arm ?chair|lounge|кресл|单人沙发|扶手椅/],
  ['sofa', /sofa|couch|диван|софа|沙发/],
  ['bench', /bench|скамь|банкетк|长凳|换鞋凳/],
  ['stool', /stool|bar chair|табурет|凳/],
  ['chair', /chair|стул|орындық|椅/],
  ['bed', /\bbed\b|кроват|төсек|床/],
  ['coffee-table', /coffee ?table|журнальн|茶几/],
  ['desk', /desk|письменн|书桌/],
  ['table', /table|console|стол|үстел|桌/],
  ['wardrobe', /wardrobe|dresser|drawer|шкаф|комод|гардероб|柜/],
  ['shelf', /shel(f|ves)|bookcase|стеллаж|полк|сөре|架/],
  ['rug', /\brug\b|carpet|ков[её]р|кілем|地毯/],
  ['curtain', /curtain|штор|занавес|перде|窗帘/],
  ['plant', /plant|fern|calathea|cactus|растени|өсімдік|植物|盆栽/],
  ['vase', /vase|ваза|花瓶/],
  ['mirror', /mirror|зеркал|айна|镜/],
  ['picture', /\bart\b|picture|painting|frame|картин|сурет|画/],
  ['tv', /\btv\b|television|телевизор|теледидар|电视/],
  ['washer', /wash|стиральн|кір жуғыш|洗衣/],
  ['fridge', /fridge|refrigerator|холодильник|тоңазытқыш|冰箱/],
  ['toilet', /toilet|унитаз|马桶/],
  ['bathtub', /bathtub|\bbath\b|ванн|浴缸/],
  ['shower', /shower|душ|淋浴/],
  ['radiator', /radiator|радиатор|батаре|暖气/],
  ['air-conditioner', /air ?conditioner|кондиционер|空调/],
  ['towel-rail', /towel|полотенц|毛巾/],
  ['coat-rack', /coat|вешалк|衣架/],
  ['sink', /\bsink\b|раковин|мойк|水槽|洗手/],
  ['clock', /clock|сағат|钟/],
]

/** The kind, or the catalogue category when no rule knows the thing. */
export function itemKind(item: KindSource): string {
  const text = [item.id, item.name, ...Object.values(item.names ?? {})]
    .join(' ')
    .toLowerCase()
    .replace(/[-_]/g, ' ')
  for (const [kind, pattern] of RULES) if (pattern.test(text)) return kind
  return item.category ?? 'other'
}

/**
 * What `current` may be swapped for: things of the same kind that hang the same way (on the floor,
 * on a wall, from the ceiling), each once, with `current` itself first.
 */
export function sameKind<T extends KindSource>(current: T, catalog: readonly T[]): T[] {
  const kind = itemKind(current)
  const others = catalog.filter(
    (item) =>
      item.id !== current.id &&
      !item.tool &&
      (item.attachTo ?? null) === (current.attachTo ?? null) &&
      itemKind(item) === kind,
  )
  const seen = new Set<string>()
  return [current, ...others].filter((item) => !seen.has(item.id) && seen.add(item.id))
}
