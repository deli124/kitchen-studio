// A graphics card pressed too hard (a large render, many tabs, a small laptop) drops the page's
// WebGPU device. Nothing draws after that until the page is loaded again, and the 3D view goes
// white or stops without a word. Every device the page asks for is watched from the start, so the
// page can say what happened and what to do; a device let go of on purpose is not a loss.

export const GPU_LOST = 'ks-gpu-lost'

export type LossInfo = { reason?: string; message?: string }
type Device = { lost?: Promise<LossInfo> }
type Adapter = { requestDevice: (...args: unknown[]) => Promise<Device> }

let lost = false
let watching = false

/** Wraps the browser's way of getting a device. Called once, before anything draws. */
export function watchGpu() {
  if (watching || typeof window === 'undefined') return
  const adapter = (window as unknown as { GPUAdapter?: { prototype: Adapter } }).GPUAdapter
  if (!adapter) return
  watching = true
  const request = adapter.prototype.requestDevice
  adapter.prototype.requestDevice = async function (this: Adapter, ...args: unknown[]) {
    const device = await request.apply(this, args)
    void device.lost?.then((info) => {
      if (info.reason === 'destroyed' || lost) return
      lost = true
      // The reason travels along, so the loss can be reported as well as shown.
      window.dispatchEvent(new CustomEvent<LossInfo>(GPU_LOST, { detail: info }))
    })
    return device
  }
}

export const gpuLost = () => lost

export function subscribeGpuLost(listener: () => void) {
  window.addEventListener(GPU_LOST, listener)
  return () => window.removeEventListener(GPU_LOST, listener)
}
