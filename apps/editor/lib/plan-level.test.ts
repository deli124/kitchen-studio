import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  clearSceneHistory,
  initSpaceDetectionSync,
  LevelNode,
  runAsSingleSceneHistoryStep,
  useScene,
  WallNode,
} from '@pascal-app/core'
import { planLevel } from './plan-level'

const g = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
g.requestAnimationFrame ??= (callback: (time: number) => void) => {
  callback(0)
  return 0
}
g.cancelAnimationFrame ??= () => {}

const BUILDING = 'building_plan_level' as AnyNodeId
const GROUND = 'level_plan_level_0' as AnyNodeId
const UPSTAIRS = 'level_plan_level_1' as AnyNodeId

test('the selected level while it is in the scene, else the lowest, and nothing for nothing', () => {
  const nodes = {
    [UPSTAIRS]: { type: 'level', level: 1 },
    [GROUND]: { type: 'level', level: 0 },
    wall_x: { type: 'wall' },
  }
  expect(planLevel(nodes, UPSTAIRS)).toBe(UPSTAIRS)
  expect(planLevel(nodes, 'level_of_another_scene')).toBe(GROUND)
  expect(planLevel(nodes, 'wall_x')).toBe(GROUND)
  expect(planLevel(nodes, null)).toBeNull()
  expect(planLevel({}, 'level_of_another_scene')).toBeNull()
})

// The editor's own scene store and room detection, as the "户型" panel raises traced walls.
let stop: () => void
let before: ReturnType<typeof useScene.getState>
beforeEach(() => {
  before = useScene.getState()
  useScene.setState({
    nodes: {
      [BUILDING]: BuildingNode.parse({ id: BUILDING, children: [GROUND] }),
      [GROUND]: LevelNode.parse({
        id: GROUND,
        parentId: BUILDING,
        children: [],
        level: 0,
        height: 2.7,
      }),
    } as Record<AnyNodeId, AnyNode>,
    rootNodeIds: [BUILDING],
    dirtyNodes: new Set<AnyNodeId>(),
    collections: {},
    materials: {},
    installedPlugins: [],
    readOnly: false,
  } as never)
  clearSceneHistory()
  const editor = { spaces: {} as unknown, setSpaces: (next: unknown) => (editor.spaces = next) }
  stop = initSpaceDetectionSync(useScene, { getState: () => editor })
})
afterEach(() => {
  stop()
  useScene.setState(before, true)
  clearSceneHistory()
})

const square = (levelId: string) =>
  (
    [
      [
        [0, 0],
        [4, 0],
      ],
      [
        [4, 0],
        [4, 3],
      ],
      [
        [4, 3],
        [0, 3],
      ],
      [
        [0, 3],
        [0, 0],
      ],
    ] as const
  ).map(([start, end]) => ({
    node: WallNode.parse({ start, end, height: 2.7, thickness: 0.2 }) as AnyNode,
    parentId: levelId as AnyNodeId,
  }))
const rooms = () => Object.values(useScene.getState().nodes).filter((n) => n.type === 'zone')

test('walls hung on a level the scene no longer has close no room: the way the bug looked', () => {
  runAsSingleSceneHistoryStep(useScene, () =>
    useScene.getState().createNodes(square('level_of_another_scene')),
  )
  expect(Object.values(useScene.getState().nodes).filter((n) => n.type === 'wall')).toHaveLength(4)
  expect(rooms()).toHaveLength(0)
})

test('on the level the panel now picks, the same walls close their room', () => {
  const level = planLevel(useScene.getState().nodes, 'level_of_another_scene')!
  runAsSingleSceneHistoryStep(useScene, () => useScene.getState().createNodes(square(level)))
  expect(rooms()).toHaveLength(1)
  expect(rooms()[0]!.parentId).toBe(GROUND)
})
