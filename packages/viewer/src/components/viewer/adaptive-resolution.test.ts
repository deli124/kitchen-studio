// @ts-expect-error — Bun types are not part of the viewer's production declaration build.
import { expect, test } from 'bun:test'
import { nextResolution } from './adaptive-resolution'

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
