/** Linear light, 4 floats a pixel, all three the same way up. */
export type NoisyPicture = {
  width: number
  height: number
  color: Float32Array
  albedo: Float32Array
  normal: Float32Array
}

/**
 * Intel Open Image Denoise (weights Apache-2.0) run by oidn-web (MIT) on the viewer's own GPU.
 * What the surfaces are (albedo) and which way they face (normal) tell it which detail is real, so
 * wood grain and edges stay sharp. Nothing is uploaded. Null where WebGPU is missing.
 */
export async function denoise({
  width,
  height,
  color,
  albedo,
  normal,
}: NoisyPicture): Promise<Float32Array | null> {
  if (!('gpu' in navigator)) return null
  const { initUNetFromURL } = await import('oidn-web')
  const net = await initUNetFromURL('/oidn/rt_hdr_alb_nrm.tza', undefined, { hdr: true, aux: true })
  // The library divides these two by 255; floats in, so dark colours keep their steps.
  const scaled = (data: Float32Array) =>
    ({ width, height, data: data.map((v) => v * 255) }) as unknown as ImageData
  try {
    return await new Promise<Float32Array>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('denoise timeout')), 60_000)
      net.tileExecute({
        color: { width, height, data: color },
        albedo: scaled(albedo),
        normal: scaled(normal),
        error: (cause: unknown) => {
          clearTimeout(timer)
          reject(cause)
        },
        done: (result) => {
          clearTimeout(timer)
          resolve((result as { data: Float32Array }).data)
        },
      })
    })
  } finally {
    net.dispose()
  }
}
