// @ts-expect-error — Bun types are not part of the viewer's production declaration build.
import { describe, expect, test } from 'bun:test'
import { classifyDevice, type DeviceSignals, isSoftwareRenderer } from './device-tier'

const desktop = (gpu: string, extra: Partial<DeviceSignals> = {}): DeviceSignals => ({
  backend: 'webgpu',
  gpu: gpu.toLowerCase(),
  fallbackAdapter: false,
  memoryGb: 8,
  cores: 8,
  touch: false,
  screenShortSide: 1080,
  mac: false,
  ...extra,
})

describe('device quality tier', () => {
  test('Low: no WebGPU, software rendering, little memory, phones, old Intel graphics', () => {
    expect(classifyDevice(desktop('nvidia geforce rtx 4070', { backend: 'webgl' }))).toBe('low')
    expect(classifyDevice(desktop('Google SwiftShader'))).toBe('low')
    expect(classifyDevice(desktop('', { fallbackAdapter: true }))).toBe('low')
    expect(classifyDevice(desktop('intel iris xe', { memoryGb: 4 }))).toBe('low')
    expect(classifyDevice(desktop('apple gpu', { touch: true, screenShortSide: 393 }))).toBe('low')
    expect(
      classifyDevice(desktop('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0)')),
    ).toBe('low')
    expect(classifyDevice(desktop('intel gen-9'))).toBe('low')
  })

  test('High: discrete GPUs and Apple Pro/Max/Ultra', () => {
    expect(classifyDevice(desktop('nvidia ampere ANGLE (NVIDIA GeForce RTX 3070)'))).toBe('high')
    expect(classifyDevice(desktop('ANGLE (AMD, AMD Radeon RX 7800 XT)'))).toBe('high')
    expect(classifyDevice(desktop('intel Intel(R) Arc(TM) A770 Graphics'))).toBe('high')
    expect(
      classifyDevice(desktop('apple metal-3 ANGLE Metal Renderer: Apple M2 Pro', { mac: true })),
    ).toBe('high')
  })

  test('Low as well: tablets, integrated GPUs, base Apple M chips, Safari, and the unknown', () => {
    for (const signals of [
      desktop('apple gpu', { touch: true, screenShortSide: 820 }),
      desktop('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)'),
      desktop('ANGLE (AMD, AMD Radeon(TM) Graphics)'),
      desktop('ANGLE Metal Renderer: Apple M1, Unspecified Version', { mac: true }),
      desktop('apple gpu', { mac: true, cores: 12 }),
      desktop('qualcomm adreno x1-85'),
      desktop(''),
    ])
      expect(classifyDevice(signals)).toBe('low')
  })

  test('a discrete card is placed by how strong it is, not by being discrete', () => {
    const tier = (gpu: string) => classifyDevice(desktop(gpu))
    // The card this was written for: 4 GB, 2016, far from the high tier.
    expect(tier('ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Ti Direct3D11 vs_5_0 ps_5_0)')).toBe('low')
    expect(tier('nvidia geforce gtx 1060 6gb')).toBe('low')
    expect(tier('nvidia geforce gtx 1650')).toBe('low')
    expect(tier('nvidia geforce gtx 960')).toBe('low')
    expect(tier('nvidia geforce gt 1030')).toBe('low')
    expect(tier('nvidia geforce mx450')).toBe('low')
    expect(tier('nvidia geforce gtx 1660 super')).toBe('medium')
    expect(tier('nvidia geforce gtx 1080 ti')).toBe('medium')
    expect(tier('nvidia geforce rtx 3050')).toBe('medium')
    expect(tier('nvidia geforce rtx 2060')).toBe('high')
    expect(tier('nvidia geforce rtx 4090')).toBe('high')
    expect(tier('amd radeon rx 550')).toBe('low')
    expect(tier('amd radeon rx 580')).toBe('medium')
    expect(tier('amd radeon rx 6600 xt')).toBe('high')
    expect(tier('intel(r) arc(tm) a380 graphics')).toBe('medium')
    // A name newer than this list is not a weak card.
    expect(tier('nvidia geforce something new')).toBe('medium')
  })

  test('software renderers are told apart from GPUs (their frame rate is capped)', () => {
    expect(isSoftwareRenderer(desktop('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))'))).toBe(
      true,
    )
    expect(isSoftwareRenderer(desktop('llvmpipe (LLVM 17.0.6, 256 bits)'))).toBe(true)
    expect(isSoftwareRenderer(desktop('', { fallbackAdapter: true }))).toBe(true)
    expect(isSoftwareRenderer(desktop('ANGLE Metal Renderer: Apple M2 Pro'))).toBe(false)
    expect(isSoftwareRenderer(desktop('NVIDIA GeForce RTX 3070', { backend: 'webgl' }))).toBe(false)
  })
})
