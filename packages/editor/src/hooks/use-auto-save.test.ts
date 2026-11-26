import { describe, expect, test } from 'bun:test'
import {
  createStoredNodeCountTracker,
  decideExitFlush,
  isSuspiciousNodeDrop,
} from './use-auto-save'

describe('isSuspiciousNodeDrop', () => {
  test('blocks populated scenes from being flushed as empty skeletons', () => {
    expect(isSuspiciousNodeDrop(12, 0)).toBe(true)
    expect(isSuspiciousNodeDrop(12, 4)).toBe(true)
  })

  test('allows ordinary edits and intentionally empty starting scenes', () => {
    expect(isSuspiciousNodeDrop(12, 11)).toBe(false)
    expect(isSuspiciousNodeDrop(4, 0)).toBe(false)
  })
})

describe('createStoredNodeCountTracker', () => {
  test('adopts a loaded graph as the baseline the guard measures against', () => {
    // The hook mounts before the scene loads, so the tracker starts at the bare
    // scaffold and only learns the real size when the load lands. Without this,
    // every session's first save compares a populated graph against ~0 and the
    // guard is dead for exactly the write that can destroy the most work.
    const tracker = createStoredNodeCountTracker(0)
    tracker.trackLoadedGraph(42)

    expect(tracker.allowWrite(0)).toBe(false)
    expect(tracker.count).toBe(42)
  })

  test('keeps blocking after a blocked write instead of adopting the empty graph', () => {
    const tracker = createStoredNodeCountTracker(0)
    tracker.trackLoadedGraph(42)

    expect(tracker.allowWrite(0)).toBe(false)
    // A debounced retry must not be the thing that finally lets the wipe land.
    expect(tracker.allowWrite(0)).toBe(false)
  })

  test('lets ordinary edits through and advances the baseline', () => {
    const tracker = createStoredNodeCountTracker(0)
    tracker.trackLoadedGraph(12)

    expect(tracker.allowWrite(13)).toBe(true)
    expect(tracker.count).toBe(13)
    expect(tracker.allowWrite(5)).toBe(true)
    expect(tracker.count).toBe(5)
  })

  test('does not treat a deliberately empty new scene as suspicious', () => {
    const tracker = createStoredNodeCountTracker(0)
    tracker.trackLoadedGraph(4)

    expect(tracker.allowWrite(0)).toBe(true)
  })

  test('lets the person undo back to the empty plan, and still stops a wipe with no history', () => {
    // Walls generated on an empty plan, then undone: 18 nodes back to the
    // 3-node scaffold. Blocked, the screen shows the empty plan while the
    // stored scene keeps the walls, which come back on the next load.
    const undone = createStoredNodeCountTracker(0)
    undone.trackLoadedGraph(18)
    expect(undone.allowWrite(3, true, true)).toBe(true)
    expect(undone.count).toBe(3)
    // The same drop from a store that was never edited, or edited without the
    // history behind it, is still taken for a wipe.
    const wiped = createStoredNodeCountTracker(0)
    wiped.trackLoadedGraph(18)
    expect(wiped.allowWrite(3)).toBe(false)
    expect(wiped.allowWrite(0, true, false)).toBe(false)
    expect(wiped.count).toBe(18)
  })

  test('adopts a smaller loaded graph, so restoring an older version still saves', () => {
    // Loading a 3-node version over a 40-node one is not a deletion.
    const tracker = createStoredNodeCountTracker(0)
    tracker.trackLoadedGraph(40)
    tracker.trackLoadedGraph(3)

    expect(tracker.allowWrite(3)).toBe(true)
  })
})

describe('decideExitFlush', () => {
  test('flushes an undo back to the empty plan, but never while a load is in flight', () => {
    const undone = { hasDirtyChanges: true, storedNodeCount: 18, currentNodeCount: 3 }
    expect(decideExitFlush({ ...undone, isLoadingScene: false, fromHistory: true })).toBe('flush')
    expect(decideExitFlush({ ...undone, isLoadingScene: false })).toBe('blocked-suspicious')
    expect(decideExitFlush({ ...undone, isLoadingScene: true, fromHistory: true })).toBe(
      'skip-loading',
    )
  })

  test('reproduces the 2026-08-16 scene-wipe sequence and skips the flush', () => {
    // The exact traced wipe (dev repro, scenes a4993ec9f1ab/1befee38f973 and
    // the live sessions of 2026-08-18):
    //  1. useAutoSave subscribes; store = initial empty state.
    //  2. useHostPanels' mount effect writes default installedPlugins — a
    //     scene-store change BEFORE the Editor's load effect runs, so the
    //     session is marked dirty with zero user edits.
    //  3. The load effect sets loading=true and calls unloadScene(); the
    //     tracker re-baselines to the transient 0-node state.
    //  4. StrictMode's simulated unmount (prod: tab close / navigation)
    //     runs the effect cleanup -> flushOnExit with an EMPTY store.
    // The flush must be skipped: the store content is transient, not data.
    expect(
      decideExitFlush({
        isLoadingScene: true,
        hasDirtyChanges: true,
        storedNodeCount: 0,
        currentNodeCount: 0,
      }),
    ).toBe('skip-loading')
  })

  test('never flushes while a load is in flight, whatever the counts say', () => {
    expect(
      decideExitFlush({
        isLoadingScene: true,
        hasDirtyChanges: true,
        storedNodeCount: 74,
        currentNodeCount: 74,
      }),
    ).toBe('skip-loading')
  })

  test('does nothing when there are no dirty changes', () => {
    expect(
      decideExitFlush({
        isLoadingScene: false,
        hasDirtyChanges: false,
        storedNodeCount: 74,
        currentNodeCount: 0,
      }),
    ).toBe('skip-clean')
  })

  test('blocks a populated-to-scaffold drop after hydration', () => {
    expect(
      decideExitFlush({
        isLoadingScene: false,
        hasDirtyChanges: true,
        storedNodeCount: 74,
        currentNodeCount: 0,
      }),
    ).toBe('blocked-suspicious')
  })

  test('flushes ordinary dirty sessions on exit', () => {
    expect(
      decideExitFlush({
        isLoadingScene: false,
        hasDirtyChanges: true,
        storedNodeCount: 74,
        currentNodeCount: 75,
      }),
    ).toBe('flush')
  })
})
