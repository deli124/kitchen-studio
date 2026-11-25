import { expect, test } from 'bun:test'
import { registerNode } from '@pascal-app/core'
import { beamDefinition, columnDefinition } from '@pascal-app/nodes'
import { collectBuildTypes } from './build-palette'

// Kitchen Studio lists only what a kitchen shop needs, whatever else the editor registers.
test('the Build palette keeps to rooms, openings and kitchens', () => {
  registerNode(beamDefinition)
  registerNode(columnDefinition)
  const ids = collectBuildTypes('default').map((type) => type.id)
  expect(new Set(ids)).toEqual(
    new Set(['wall', 'door', 'window', 'kitchen', 'slab', 'ceiling', 'column']),
  )
})
