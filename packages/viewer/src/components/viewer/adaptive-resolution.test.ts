// @ts-expect-error — Bun types are not part of the viewer's production declaration build.
import { expect, test } from 'bun:test'
import { loweringFailed, nextResolution, nextStep, steppingFailed } from './adaptive-resolution'

const run = (ms: number, n = 45) => Array(n).fill(ms) as number[]

test('resolution only goes down, one step at a time, and never below the floor', () => {
  expect(nextResolution(1.5, run(16.7))).toBeNull()
  expect(nextResolution(1.5, run(33))).toBe(1.25)
  expect(nextResolution(0.75, run(80))).toBeNull()
  expect(nextResolution(0.8, run(80))).toBe(0.75)
  // Too few frames, or a few hitches among good ones, decide nothing.
  expect(nextResolution(1.5, run(33, 20))).toBeNull()
  expect(nextResolution(1.5, [...run(16.7, 35), ...run(90, 10)])).toBeNull()
})

test('a picture that is no faster when smaller gets its resolution back', () => {
  // A browser saving battery: 33 ms a frame at any size.
  expect(loweringFailed(1.5, 1.25, 33, run(33))).toBe(false) // one step is too early to tell
  expect(loweringFailed(1.5, 1, 33, run(33))).toBe(true)
  expect(loweringFailed(1, 0.75, 33, run(33))).toBe(true) // the floor is as far as it goes
  // A weak GPU: fewer pixels really are faster, so it stays low.
  expect(loweringFailed(1.5, 1, 33, run(16.7))).toBe(false)
  expect(loweringFailed(1.5, 0.75, 50, run(33))).toBe(false)
  expect(loweringFailed(1.5, 1, 33, run(33, 20))).toBe(false)
})

test('effects are given up before pixels, and a tier the person chose is left alone', () => {
  expect(nextStep({ tier: 'high', dpr: 1.5 }, true)).toEqual({ tier: 'medium', dpr: 1.5 })
  expect(nextStep({ tier: 'medium', dpr: 1.25 }, true)).toEqual({ tier: 'low', dpr: 1.25 })
  expect(nextStep({ tier: 'low', dpr: 1.5 }, true)).toEqual({ tier: 'low', dpr: 1.25 })
  expect(nextStep({ tier: 'low', dpr: 0.75 }, true)).toBeNull()
  // Chosen by hand: only the pixels may go.
  expect(nextStep({ tier: 'high', dpr: 1.5 }, false)).toEqual({ tier: 'high', dpr: 1.25 })
  expect(nextStep({ tier: 'high', dpr: 0.75 }, false)).toBeNull()
})

test('steps that bought nothing are undone, once two have been tried or none is left', () => {
  expect(steppingFailed(1, false, 60, run(60))).toBe(false)
  expect(steppingFailed(2, false, 60, run(60))).toBe(true)
  expect(steppingFailed(1, true, 60, run(60))).toBe(true)
  // An old card that went from 16 to 40 frames a second keeps what it gave up.
  expect(steppingFailed(2, false, 60, run(25))).toBe(false)
})
