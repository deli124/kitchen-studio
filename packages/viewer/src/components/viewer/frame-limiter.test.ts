import { describe, expect, test } from 'bun:test'
import { createActivity, createFrameClock } from './frame-limiter'

test('a still picture is drawn rarely, and anything that happens wakes it at once', () => {
  let now = 0
  const activity = createActivity(() => now)
  now = 8001
  expect(activity.active()).toBe(false)
  activity.touch()
  expect(activity.active()).toBe(true)
  now += 2501
  expect(activity.active()).toBe(false)
})

describe('createFrameClock', () => {
  test('a 60 Hz display that runs a hair early is not skipped', () => {
    const clock = createFrameClock()
    clock.sample(0, 1000 / 60)
    let drawn = 0
    for (let i = 1; i <= 600; i++) if (clock.sample(i * 16.6, 1000 / 60) !== null) drawn++
    expect(drawn).toBe(600)
    const fast = createFrameClock()
    fast.sample(0, 1000 / 60)
    let half = 0
    for (let i = 1; i <= 1200; i++) if (fast.sample(i * 8.333, 1000 / 60) !== null) half++
    expect(half).toBeGreaterThan(590)
    expect(half).toBeLessThan(610)
  })

  test('uses the first rAF sample only as a wall-time baseline', () => {
    const clock = createFrameClock(12)

    expect(clock.sample(60_000, 20)).toBeNull()
    expect(clock.sample(60_020, 20)).toBeCloseTo(12.02)
  })

  test('preserves the synthetic time across limiter restarts', () => {
    const firstLimiter = createFrameClock(0)
    firstLimiter.sample(1_000, 20)
    const priorTime = firstLimiter.sample(2_000, 20)
    if (priorTime === null) throw new Error('frame expected')

    const restartedLimiter = createFrameClock(priorTime)
    expect(restartedLimiter.sample(75_000, 1000 / 30)).toBeNull()
    expect(restartedLimiter.sample(75_034, 1000 / 30)).toBeCloseTo(priorTime + 1 / 30)
  })

  test('carries sub-frame remainder into the next sample', () => {
    const clock = createFrameClock()
    clock.sample(100, 20)

    expect(clock.sample(145, 20)).toBeCloseTo(0.04)
    expect(clock.sample(160, 20)).toBeCloseTo(0.06)
  })

  test('supports monotonic timer and resume kicks', () => {
    const clock = createFrameClock(2)

    expect(clock.step(0.02)).toBeCloseTo(2.02)
    expect(clock.step(0.001)).toBeCloseTo(2.021)
  })
})
