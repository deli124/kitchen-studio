import { expect, test } from 'bun:test'
import { buildKitchen, DEFAULT_BRIEF } from '@kitchen/quote'
import { interiorView } from '../components/kitchen/interior-camera'

test('the camera stands in the room, clear of furniture, and never behind the fridge', () => {
  for (const shape of ['I', 'L', 'U', 'wardrobe'] as const)
    for (const roomWidth of [3600, 4200, 5200]) {
      const graph = buildKitchen({
        ...DEFAULT_BRIEF,
        shape,
        roomWidth,
        roomDepth: 3200,
        legLength: 2600,
      })
      const view = interiorView(graph)!
      const [x, y, z] = view.position
      expect(x).toBeGreaterThan(0.2)
      expect(x).toBeLessThan(roomWidth / 1000 - 0.2)
      expect(z).toBeGreaterThan(0.2)
      expect(z).toBeLessThan(3)
      expect(y).toBeLessThan(2)
      // The back wall run takes the first 600 mm of every layout; the U's fridge is at x < 0.6, z 2–2.6.
      expect(z).toBeGreaterThan(0.9)
      if (shape === 'U') expect(x).toBeGreaterThan(0.85)
    }
})
