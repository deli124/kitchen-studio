import type { MaterialCatalogItem } from './material-library'

/**
 * Kitchen Studio's own finishes, beside upstream's: what the shops' rooms need and upstream has no
 * id for. A textured one takes its pictures from `CC0_MATERIALS` by the same id, as upstream's do.
 */

const plain = (
  color: string,
  roughness: number,
): MaterialCatalogItem['preset']['mapProperties'] => ({
  color,
  roughness,
  metalness: 0,
  repeatX: 1,
  repeatY: 1,
  rotation: 0,
  wrapS: 'Repeat',
  wrapT: 'Repeat',
  normalScaleX: 1,
  normalScaleY: 1,
  emissiveIntensity: 1,
  displacementScale: 0,
  transparent: false,
  flipY: true,
  bumpScale: 1,
  emissiveColor: '#000000',
  aoMapIntensity: 1,
  side: 0,
  opacity: 1,
  lightMapIntensity: 1,
})

export const KITCHEN_MATERIALS: MaterialCatalogItem[] = [
  // A stretch ceiling is a PVC film pulled flat under the slab: matte reads like fine plaster,
  // satin has a soft sheen, gloss mirrors the room (its look is the reflection, not the colour).
  {
    id: 'ks-stretch-matte',
    label: 'Stretch ceiling, matte',
    category: 'colors',
    surfaces: ['ceiling'],
    description: 'Stretch ceiling film, matte white',
    previewColor: '#eeede9',
    preset: { maps: {}, mapProperties: plain('#eeede9', 0.8) },
  },
  {
    id: 'ks-stretch-satin',
    label: 'Stretch ceiling, satin',
    category: 'colors',
    surfaces: ['ceiling'],
    description: 'Stretch ceiling film, satin white',
    previewColor: '#f0efeb',
    preset: { maps: {}, mapProperties: plain('#f0efeb', 0.35) },
  },
  {
    id: 'ks-stretch-gloss',
    label: 'Stretch ceiling, gloss',
    category: 'colors',
    surfaces: ['ceiling'],
    description: 'Stretch ceiling film, gloss white',
    previewColor: '#f3f3f1',
    preset: { maps: {}, mapProperties: plain('#f3f3f1', 0.06) },
  },
  {
    id: 'ks-stretch-gloss-cream',
    label: 'Stretch ceiling, gloss cream',
    category: 'colors',
    surfaces: ['ceiling'],
    description: 'Stretch ceiling film, gloss cream',
    previewColor: '#ece3d2',
    preset: { maps: {}, mapProperties: plain('#ece3d2', 0.06) },
  },
  {
    id: 'ks-gypsum-board',
    label: 'Gypsum board, painted',
    category: 'colors',
    surfaces: ['ceiling', 'wall'],
    description: 'Gypsum board ceiling, painted white',
    previewColor: '#ebeae6',
    preset: { maps: {}, mapProperties: plain('#ebeae6', 0.92) },
  },
  // The LED strip in a stepped ceiling's cove: it glows, and in a traced picture it lights.
  {
    id: 'ks-led-strip',
    label: 'LED strip',
    category: 'colors',
    surfaces: ['ceiling'],
    description: 'LED strip, warm white',
    previewColor: '#fff1d6',
    preset: {
      maps: {},
      mapProperties: {
        ...plain('#fff1d6', 0.5),
        emissiveColor: '#ffd9a8',
        emissiveIntensity: 2.5,
      },
    },
  },
]
