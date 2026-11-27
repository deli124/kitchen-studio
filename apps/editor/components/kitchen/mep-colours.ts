import type { PipeKind, Wiring } from '@kitchen/quote'

/** One colour to a kind of circuit, so a line can be followed back to the panel; drawings and editor alike. */
export const CIRCUIT_COLOUR: Record<Wiring['circuits'][number]['kind'], string> = {
  light: '#b8730a',
  socket: '#1d5fa8',
  kitchen: '#1f8a4c',
  wet: '#0e8f96',
  hob: '#b3261e',
  oven: '#b3261e',
  dishwasher: '#7a3fb0',
  washer: '#7a3fb0',
}

/** Cold blue, hot red, the drain grey (drawn dashed). */
export const PIPE_COLOUR: Record<PipeKind, string> = {
  cold: '#1d6fd8',
  hot: '#d0342c',
  drain: '#6b6b6b',
}
