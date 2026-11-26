import { describe, expect, test } from 'bun:test'
import {
  FADE_SECONDS,
  frameAt,
  SHOT_SECONDS,
  shotView,
  videoBitrate,
  videoSeconds,
  videoType,
} from './tour-video'

describe('a film of the rooms', () => {
  test('runs a shot for every room, less the time two rooms share', () => {
    expect(videoSeconds(0)).toBe(0)
    expect(videoSeconds(1)).toBe(SHOT_SECONDS)
    expect(videoSeconds(4)).toBeCloseTo(4 * SHOT_SECONDS - 3 * FADE_SECONDS)
  })

  test('shows every room in turn, each from its beginning to its end', () => {
    const rooms = 4
    const seen = new Map<number, number[]>()
    for (let time = 0; time <= videoSeconds(rooms); time += 0.05) {
      const frame = frameAt(time, rooms)
      for (const shot of [frame, frame.next])
        if (shot) seen.set(shot.room, [...(seen.get(shot.room) ?? []), shot.progress])
    }
    expect([...seen.keys()]).toEqual([0, 1, 2, 3])
    for (const progress of seen.values()) {
      expect(Math.min(...progress)).toBeLessThan(0.02)
      expect(Math.max(...progress)).toBeGreaterThan(0.98)
      // Never backwards: the camera does not jump within a room.
      for (let i = 1; i < progress.length; i++)
        expect(progress[i]!).toBeGreaterThanOrEqual(progress[i - 1]! - 1e-9)
    }
  })

  test('one room fades into the next without a cut', () => {
    const step = SHOT_SECONDS - FADE_SECONDS
    expect(frameAt(step - 0.01, 3).next).toBeNull()
    const start = frameAt(step + 0.01, 3)
    expect([start.room, start.next?.room]).toEqual([0, 1])
    expect(start.next!.mix).toBeLessThan(0.05)
    const end = frameAt(step + FADE_SECONDS - 0.01, 3)
    expect(end.next!.mix).toBeGreaterThan(0.95)
    expect(frameAt(step + FADE_SECONDS + 0.01, 3)).toMatchObject({ room: 1, next: null })
    // Past the end the last room stays.
    expect(frameAt(999, 3)).toMatchObject({ room: 2, progress: 1, next: null })
  })

  test('the camera turns across the view it was taken for, and no further', () => {
    expect(shotView(0).yaw).toBeCloseTo(-1.1)
    expect(shotView(0.5).yaw).toBeCloseTo(0)
    expect(shotView(1).yaw).toBeCloseTo(1.1)
    expect(shotView(1).fov).toBeLessThan(shotView(0).fov)
  })

  test('a film of any length stays small enough to send as a video', () => {
    for (const rooms of [1, 4, 8, 16]) {
      const seconds = videoSeconds(rooms)
      expect((videoBitrate(seconds) * seconds) / 8).toBeLessThanOrEqual(14_000_001)
    }
    expect(videoBitrate(videoSeconds(2))).toBe(4_000_000)
  })

  test('records what phones play where the browser can', () => {
    expect(videoType(() => true)).toEqual({ mime: 'video/mp4;codecs=avc1.640028', ext: 'mp4' })
    expect(videoType((type) => type.startsWith('video/webm'))?.ext).toBe('webm')
    expect(videoType(() => false)).toBeNull()
  })
})
