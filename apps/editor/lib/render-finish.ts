// What a part is made of, as far as a traced picture needs to know. Told from where the part sits
// in the exported model and what its material is called; kept free of the 3D library so the rules
// can be tested as a table.

/** As much of a material as the rules look at. */
export type FinishInput = {
  name: string
  roughness: number
  metalness: number
  color: { r: number; g: number; b: number }
  map?: unknown
}

/**
 * How a part is finished for a traced picture, told from where it sits in the model and what its
 * material is called. Null leaves it as the editor drew it.
 */
export function finishOf(
  path: string,
  material: FinishInput,
): { kind: string; roughness?: number; metalness?: number } | null {
  if (material.name === 'mirror') return { kind: 'mirror', metalness: 1, roughness: 0.08 }
  if (material.name === 'lamp') return { kind: 'lamp' }
  if (material.metalness >= 0.5) {
    // Bright metal is polished right through; dark steel keeps some of its own grey, or indoors,
    // with little bright to mirror, it would turn black.
    const { r, g, b } = material.color
    const bright = (r + g + b) / 3 > 0.35
    return {
      kind: 'metal',
      metalness: bright ? 1 : Math.min(material.metalness, 0.6),
      roughness: Math.min(material.roughness, bright ? 0.25 : 0.35),
    }
  }
  if (material.name === 'wood' || material.name === 'wood-dark')
    return { kind: 'wood', roughness: 0.4 }
  if (path.includes('cabinet-run-countertop')) return { kind: 'worktop', roughness: 0.3 }
  if (/cabinet-(door|drawer-front)/.test(path)) return { kind: 'front', roughness: 0.32 }
  if (/cabinet-(side|bottom|top|back|shelf|deck)|cabinet-run-plinth/.test(path))
    return { kind: 'carcass', roughness: 0.6 }
  if (/(^|\/)slab/.test(path) && material.map) return { kind: 'floor', roughness: 0.42 }
  if (/(^|\/)door/.test(path)) return { kind: 'door', roughness: 0.5 }
  return null
}
