import type { MessageKey } from '@kitchen/quote/messages'

/**
 * What the app itself brings for floors, walls and ceilings, so a room can be finished with no
 * supplier: library material ids, in groups the finish picker shows under their heading.
 */
export const BUILT_IN = {
  floor: {
    m_gWood: [
      'wood-floorplank1',
      'wood-woodparquet14',
      'wood-woodparquet121',
      'wood-woodplank48',
      'wood-hungarianparquet10',
      'wood-hungarianparquet2',
      'wood-finewood27',
      'wood-woodfine22',
      'wood-squareparquet23',
    ],
    m_gTile: [
      'flooring-tile85a',
      'flooring-ceramic53',
      'flooring-statuarettowhite',
      'flooring-lightceramic24',
      'flooring-tile79',
      'flooring-terrazzo19',
      'flooring-tile86',
      'flooring-darkceramic22',
      'concrete-polished',
    ],
  },
  wall: {
    m_gPaint: [
      'preset-white',
      'preset-softwhite',
      'preset-cream',
      'preset-beige',
      'preset-sand',
      'preset-greige',
      'preset-lightgrey',
      'preset-midgrey',
      'preset-blush',
      'preset-peach',
      'preset-paleyellow',
      'preset-mint',
      'preset-sage',
      'preset-paleteal',
      'preset-powderblue',
      'preset-lavender',
      'preset-terracotta',
      'preset-charcoal',
    ],
    m_gPlaster: [
      'concrete-plaster',
      'concrete-stucco',
      'concrete-drywall',
      'concrete-raw',
      'flooring-tiles3',
      'flooring-tiles4',
      'flooring-tile20',
      'flooring-statuarettowhite',
      'flooring-wallstone1',
    ],
  },
  ceiling: {
    m_gCeilPaint: [
      'preset-white',
      'preset-softwhite',
      'preset-cream',
      'preset-lightgrey',
      'preset-beige',
      'preset-powderblue',
    ],
    m_gCeilStretch: [
      'ks-stretch-matte',
      'ks-stretch-satin',
      'ks-stretch-gloss',
      'ks-stretch-gloss-cream',
    ],
    m_gCeilBoard: [
      'ks-gypsum-board',
      'wood-finewood27',
      'wood-woodfine1',
      'wood-squareparquet23',
      'wood-woodfine22',
    ],
  },
} as const satisfies Record<
  'floor' | 'wall' | 'ceiling',
  Partial<Record<MessageKey, readonly string[]>>
>
