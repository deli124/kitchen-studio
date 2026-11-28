import type { Lang, SceneGraphLike, SceneNode } from './types'

/** Where a finish can go. */
export type FinishTarget = 'frontLower' | 'frontUpper' | 'worktop' | 'carcass' | 'handle'
export type FinishKind = 'color' | 'wood' | 'stone' | 'metal'
export type Finish = {
  ref: string
  kind: FinishKind
  names: Record<Lang, string>
  targets: FinishTarget[]
}

const FRONT: FinishTarget[] = ['frontLower', 'frontUpper', 'carcass']
const ALL: FinishTarget[] = [...FRONT, 'worktop']

function f(
  id: string,
  kind: FinishKind,
  targets: FinishTarget[],
  ru: string,
  kk: string,
  zh: string,
  en: string,
): Finish {
  return { ref: `library:${id}`, kind, targets, names: { ru, kk, zh, en } }
}

/** Colours come from the editor's palette; wood, stone and concrete are CC0 pictures from Poly Haven. */
export const FINISHES: Finish[] = [
  f('preset-white', 'color', ALL, 'Белый', 'Ақ', '白色', 'White'),
  f('preset-softwhite', 'color', FRONT, 'Тёплый белый', 'Жылы ақ', '暖白', 'Soft white'),
  f('preset-cream', 'color', FRONT, 'Кремовый', 'Кілегей түсті', '奶油色', 'Cream'),
  f('preset-beige', 'color', FRONT, 'Бежевый', 'Қоңырқай сары', '米色', 'Beige'),
  f('preset-greige', 'color', FRONT, 'Серо-бежевый', 'Сұр-қоңырқай', '灰米色', 'Greige'),
  f('preset-lightgrey', 'color', FRONT, 'Светло-серый', 'Ашық сұр', '浅灰', 'Light grey'),
  f('preset-midgrey', 'color', FRONT, 'Серый', 'Сұр', '中灰', 'Grey'),
  f('preset-charcoal', 'color', ALL, 'Графит', 'Графит', '石墨灰', 'Charcoal'),
  f('preset-nearblack', 'color', ALL, 'Чёрный', 'Қара', '黑色', 'Black'),
  f('preset-sage', 'color', FRONT, 'Шалфей', 'Шалфей', '鼠尾草绿', 'Sage'),
  f('preset-olive', 'color', FRONT, 'Оливковый', 'Зәйтүн түсті', '橄榄绿', 'Olive'),
  f('preset-forest', 'color', FRONT, 'Лесной зелёный', 'Орман жасылы', '森林绿', 'Forest green'),
  f('preset-slateblue', 'color', FRONT, 'Серо-синий', 'Сұр-көк', '灰蓝', 'Slate blue'),
  f('preset-navy', 'color', FRONT, 'Тёмно-синий', 'Қою көк', '深蓝', 'Navy'),
  f('preset-dustyrose', 'color', FRONT, 'Пыльная роза', 'Күңгірт қызғылт', '灰粉', 'Dusty rose'),
  f('wood-finewood27', 'wood', ALL, 'Дуб', 'Емен', '橡木', 'Oak'),
  f('wood-woodfine1', 'wood', ALL, 'Ясень', 'Шаған', '白蜡木', 'Ash'),
  f('wood-woodfine2', 'wood', ALL, 'Клён', 'Үйеңкі', '枫木', 'Maple'),
  f('wood-woodfine22', 'wood', ALL, 'Серый дуб', 'Сұр емен', '灰橡木', 'Grey oak'),
  f('wood-woodplank19', 'wood', ALL, 'Дуб мокко', 'Мокко емен', '摩卡橡木', 'Mocha oak'),
  f('wood-squareparquet21', 'wood', ALL, 'Чёрный дуб', 'Қара емен', '黑橡木', 'Black oak'),
  f('wood-squareparquet23', 'wood', ALL, 'Орех', 'Жаңғақ', '胡桃木', 'Walnut'),
  f(
    'wood-woodenparquet11',
    'wood',
    ALL,
    'Американский орех',
    'Америка жаңғағы',
    '美国黑胡桃',
    'American walnut',
  ),
  f('wood-woodfine24', 'wood', ALL, 'Вишня', 'Шие', '樱桃木', 'Cherry'),
  f('wood-woodfine13', 'wood', ALL, 'Бамбук', 'Бамбук', '竹木', 'Bamboo'),
  f(
    'wood-woodfine11',
    'wood',
    ['worktop'],
    'Клеёный дуб',
    'Желімделген емен',
    '拼板木',
    'Butcher block',
  ),
  f(
    'flooring-statuarettowhite',
    'stone',
    ['worktop'],
    'Белый мрамор',
    'Ақ мәрмәр',
    '白色大理石',
    'White marble',
  ),
  f(
    'flooring-darkceramic22',
    'stone',
    ['worktop'],
    'Чёрный мрамор',
    'Қара мәрмәр',
    '黑色大理石',
    'Black marble',
  ),
  f(
    'flooring-greenquartzitea',
    'stone',
    ['worktop'],
    'Белый кварц',
    'Ақ кварц',
    '白色石英石',
    'White quartz',
  ),
  f(
    'flooring-lightceramic24',
    'stone',
    ['worktop'],
    'Серый кварц',
    'Сұр кварц',
    '灰色石英石',
    'Grey quartz',
  ),
  f(
    'flooring-tile79',
    'stone',
    ['worktop'],
    'Светлый гранит',
    'Ашық гранит',
    '浅色花岗岩',
    'Light granite',
  ),
  f(
    'flooring-greenlabradorite',
    'stone',
    ['worktop'],
    'Тёмный гранит',
    'Қою гранит',
    '深色花岗岩',
    'Dark granite',
  ),
  f('flooring-terrazzo19', 'stone', ['worktop'], 'Терраццо', 'Терраццо', '水磨石', 'Terrazzo'),
  // Worktops added with the larger CC0 library (ambientCG and Poly Haven).
  f(
    'ks-worktop-oak',
    'wood',
    ['worktop'],
    'Дубовая столешница',
    'Емен үстел беті',
    '橡木台面',
    'Oak worktop',
  ),
  f(
    'ks-worktop-smoked-oak',
    'wood',
    ['worktop'],
    'Копчёный дуб',
    'Ысталған емен',
    '烟熏橡木',
    'Smoked oak',
  ),
  f('ks-worktop-wenge', 'wood', ['worktop'], 'Венге', 'Венге', '鸡翅木', 'Wenge'),
  f(
    'ks-worktop-birch-block',
    'wood',
    ['worktop'],
    'Клеёная берёза',
    'Желімделген қайың',
    '桦木拼板',
    'Birch block',
  ),
  f(
    'ks-worktop-steel',
    'metal',
    ['worktop'],
    'Нержавеющая сталь',
    'Тот баспайтын болат',
    '不锈钢',
    'Stainless steel',
  ),
  f(
    'ks-worktop-granite-grey',
    'stone',
    ['worktop'],
    'Серый гранит',
    'Сұр гранит',
    '灰色花岗岩',
    'Grey granite',
  ),
  f(
    'ks-worktop-granite-brown',
    'stone',
    ['worktop'],
    'Коричневый гранит',
    'Қоңыр гранит',
    '棕色花岗岩',
    'Brown granite',
  ),
  f(
    'ks-marble-carrara',
    'stone',
    ['worktop'],
    'Каррара',
    'Каррара мәрмәрі',
    '卡拉拉白大理石',
    'Carrara marble',
  ),
  f(
    'ks-marble-crema',
    'stone',
    ['worktop'],
    'Крема марфил',
    'Крема мәрмәрі',
    '米黄大理石',
    'Crema marble',
  ),
  f(
    'ks-terrazzo-white',
    'stone',
    ['worktop'],
    'Белый терраццо',
    'Ақ терраццо',
    '白色水磨石',
    'White terrazzo',
  ),
  f(
    'concrete-raw',
    'stone',
    ['worktop', 'frontLower', 'frontUpper'],
    'Бетон',
    'Бетон',
    '水泥',
    'Concrete',
  ),
  f('metal-chrome', 'metal', ['handle'], 'Хром', 'Хром', '亮铬', 'Chrome'),
  f('metal-steel', 'metal', ['handle'], 'Сталь', 'Болат', '拉丝钢', 'Steel'),
  f('metal-black', 'metal', ['handle'], 'Чёрный матовый', 'Күңгірт қара', '哑光黑', 'Matte black'),
  f('metal-brass', 'metal', ['handle'], 'Латунь', 'Жез', '黄铜', 'Brass'),
  f('metal-bronze', 'metal', ['handle'], 'Бронза', 'Қола', '古铜', 'Bronze'),
]

const SLOT: Record<FinishTarget, string> = {
  frontLower: 'front',
  frontUpper: 'front',
  worktop: 'countertop',
  carcass: 'carcass',
  handle: 'hardware',
}
const DEFAULT_REF: Record<FinishTarget, string> = {
  frontLower: 'library:preset-softwhite',
  frontUpper: 'library:preset-softwhite',
  worktop: 'library:wood-finewood27',
  carcass: 'library:preset-softwhite',
  handle: 'library:metal-chrome',
}

function isCabinet(node: SceneNode) {
  return node.type === 'cabinet' || node.type === 'cabinet-module'
}

/** Hangs on the wall: a wall run, a module in one, or a module on top of another module. */
export function isUpper(nodes: SceneGraphLike['nodes'], node: SceneNode): boolean {
  if (node.type === 'cabinet') return node.runTier === 'wall'
  const parent = node.parentId ? nodes[node.parentId] : undefined
  return (
    parent?.type === 'cabinet-module' || (parent?.type === 'cabinet' && parent.runTier === 'wall')
  )
}

function belongs(nodes: SceneGraphLike['nodes'], node: SceneNode, target: FinishTarget): boolean {
  if (!isCabinet(node)) return false
  if (target === 'frontLower') return !isUpper(nodes, node)
  if (target === 'frontUpper') return isUpper(nodes, node)
  if (target === 'worktop') return node.type === 'cabinet'
  return true
}

/** The edits that put a finish on every matching cabinet. */
export function finishUpdates(graph: SceneGraphLike, target: FinishTarget, ref: string) {
  return Object.values(graph.nodes)
    .filter((node) => belongs(graph.nodes, node, target))
    .map((node) => ({
      id: node.id,
      data: {
        slots: { ...(node.slots as Record<string, string> | undefined), [SLOT[target]]: ref },
      },
    }))
}

/** What is on the cabinets now, most used first. Cabinets can be painted one by one. */
export function finishesInUse(graph: SceneGraphLike, target: FinishTarget): string[] {
  const counts = new Map<string, number>()
  for (const node of Object.values(graph.nodes)) {
    if (!belongs(graph.nodes, node, target)) continue
    if (target !== 'worktop' && node.type !== 'cabinet-module') continue
    if (target === 'worktop' && (node.withCountertop === false || isUpper(graph.nodes, node)))
      continue
    const ref =
      (node.slots as Record<string, string> | undefined)?.[SLOT[target]] ?? DEFAULT_REF[target]
    counts.set(ref, (counts.get(ref) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([ref]) => ref)
}

export function finishName(ref: string, lang: Lang): string | null {
  return FINISHES.find((finish) => finish.ref === ref)?.names[lang] ?? null
}
