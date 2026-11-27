import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  clearSceneHistory,
  type FloorplanMoveTargetSession,
  ItemNode,
  LevelNode,
  nodeRegistry,
  registerNode,
  useLiveNodeOverrides,
  useScene,
} from '@pascal-app/core'
import {
  type FloorFootprint,
  type FloorPlacementVerdict,
  setFloorPlacementAdvisor,
  useEditor,
} from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { itemDefinition } from './definition'
import { itemFloorplanMoveTarget } from './floorplan-move'

// The 2D floor-plan move asks the same host placement advisor as the 3D placement coordinator.

const LEVEL_ID = 'level_item-2d-advisor' as AnyNodeId
const ITEM_ID = 'item_item-2d-advisor' as AnyNodeId
const asset = {
  id: 'box',
  category: 'decor',
  name: 'Box',
  thumbnail: '/box.png',
  src: '/box.glb',
  dimensions: [0.5, 0.5, 0.5] as [number, number, number],
}

let reports: [FloorFootprint | null, FloorPlacementVerdict | null][] = []
let removeAdvisor = () => {}

const modifiers = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false }
const nodes = () => useScene.getState().nodes as Record<AnyNodeId, AnyNode>
const live = () => useLiveNodeOverrides.getState().get(ITEM_ID) as Partial<ItemNode> | undefined

/** A move of the item on the plan, grabbed at the plan origin (moves are relative to the grab). */
function carry(id = ITEM_ID): FloorplanMoveTargetSession {
  const node = nodes()[id] as ItemNode
  useEditor.getState().setMovingNode(node)
  const session = itemFloorplanMoveTarget({ node, nodes: nodes() } as never)
  session.apply({ planPoint: [0, 0], modifiers })
  return session
}

function snapping(mode: 'lines' | 'off') {
  useEditor.setState({
    snappingModeByContext: { ...useEditor.getState().snappingModeByContext, item: mode },
  })
}

beforeEach(() => {
  if (!nodeRegistry.get('item')) registerNode(itemDefinition)
  useScene.setState({
    nodes: { [LEVEL_ID]: LevelNode.parse({ id: LEVEL_ID, level: 0, height: 3, children: [] }) },
    rootNodeIds: [LEVEL_ID],
    dirtyNodes: new Set<AnyNodeId>(),
    collections: {},
    materials: {},
    readOnly: false,
  } as never)
  useScene.getState().applyNodeChanges({
    create: [
      { node: ItemNode.parse({ id: ITEM_ID, parentId: LEVEL_ID, asset, position: [1, 0, 1] }) },
      {
        node: ItemNode.parse({
          id: 'item_item-2d-advisor-lamp',
          parentId: LEVEL_ID,
          asset: { ...asset, id: 'lamp', attachTo: 'ceiling' },
          position: [1, 2.5, 1],
        }),
      },
    ].map(({ node }) => ({ node, parentId: LEVEL_ID })),
  })
  clearSceneHistory()
  useLiveNodeOverrides.getState().clearAll()
  useEditor.setState({ mode: 'build', movingNodeOrigin: null, gridSnapStep: 0.5 } as never)
  useViewer.setState({
    selection: { buildingId: null, levelId: LEVEL_ID, zoneId: null, selectedIds: [] },
  } as never)
  snapping('lines')
  reports = []
  // A wall face at x = 3.25: within 0.15 the box slides onto it; past 3.5 it is in the wall.
  removeAdvisor = setFloorPlacementAdvisor({
    snap: (f) =>
      Math.abs(f.x + f.width / 2 - 3.25) <= 0.15 ? [3.25 - f.width / 2 - f.x, 0] : null,
    block: (f) => (f.x > 3.5 ? 'wall' : null),
    report: (footprint, verdict) => reports.push([footprint, verdict]),
  })
})

afterEach(() => {
  removeAdvisor()
  useEditor.getState().setMovingNode(null)
  useLiveNodeOverrides.getState().clearAll()
  clearSceneHistory()
})

describe('2D floor move and the placement advisor', () => {
  test('near a wall it slides onto it, reports where it stands, and drops there', () => {
    const session = carry()
    session.apply({ planPoint: [1.9, 0], modifiers })
    expect(live()?.position).toEqual([3, 0, 1])
    expect(reports.at(-1)).toEqual([
      { itemId: ITEM_ID, levelId: LEVEL_ID, x: 3, z: 1, rotationY: 0, width: 0.5, depth: 0.5 },
      { placeable: true, reason: null },
    ])
    expect(session.canCommit()).toBe(true)
    session.commit?.()
    expect((nodes()[ITEM_ID] as ItemNode).position).toEqual([3, 0, 1])
  })

  test('with snapping off it does not slide', () => {
    snapping('off')
    const session = carry()
    session.apply({ planPoint: [1.9, 0], modifiers })
    expect(live()?.position).toEqual([2.9, 0, 1])
    expect(reports.at(-1)?.[1]).toEqual({ placeable: true, reason: null })
  })

  test('a refused spot is shown with the reason but not committed; Alt places it anyway', () => {
    const session = carry()
    session.apply({ planPoint: [2.7, 0], modifiers })
    expect(live()?.position).toEqual([3.7, 0, 1])
    expect(reports.at(-1)?.[1]).toEqual({ placeable: false, reason: 'wall' })
    expect(session.canCommit()).toBe(false)
    session.apply({ planPoint: [2.7, 0], modifiers: { ...modifiers, altKey: true } })
    expect(reports.at(-1)?.[1]).toEqual({ placeable: true, reason: null })
    expect(session.canCommit()).toBe(true)
  })

  test('onto another piece it is refused as in 3D, unless the host overlooks that piece', () => {
    const other = ItemNode.parse({ parentId: LEVEL_ID, asset, position: [2, 0, 1] })
    useScene.getState().createNode(other, LEVEL_ID)
    const session = carry()
    session.apply({ planPoint: [0.8, 0], modifiers })
    expect(live()?.position).toEqual([1.8, 0, 1])
    expect(reports.at(-1)?.[1]).toEqual({ placeable: false, reason: 'overlap' })
    expect(session.canCommit()).toBe(false)
    removeAdvisor()
    let asked: readonly string[] = []
    removeAdvisor = setFloorPlacementAdvisor({
      allow: (_footprint, conflicts) => {
        asked = conflicts
        return true
      },
      report: (footprint, verdict) => reports.push([footprint, verdict]),
    })
    const overlooked = carry()
    overlooked.apply({ planPoint: [0.8, 0], modifiers })
    expect(asked).toEqual([other.id])
    expect(reports.at(-1)?.[1]).toEqual({ placeable: true, reason: null })
    expect(overlooked.canCommit()).toBe(true)
  })

  test('with no advisor, or for a piece not on the floor, nothing is asked', () => {
    removeAdvisor()
    const session = carry()
    session.apply({ planPoint: [2.7, 0], modifiers })
    expect(live()?.position).toEqual([3.7, 0, 1])
    expect(session.canCommit()).toBe(true)
    expect(reports).toEqual([])
    removeAdvisor = setFloorPlacementAdvisor({ report: (f, v) => reports.push([f, v]) })
    carry('item_item-2d-advisor-lamp' as AnyNodeId).apply({ planPoint: [1, 0], modifiers })
    expect(reports).toEqual([])
  })
})
