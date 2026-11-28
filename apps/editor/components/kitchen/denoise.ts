/** Linear light, 4 floats a pixel, all three the same way up. */
export type NoisyPicture = {
  width: number
  height: number
  color: Float32Array
  albedo: Float32Array
  normal: Float32Array
}

type Net = Awaited<ReturnType<typeof import('oidn-web')['initUNetFromURL']>>

/**
 * The network, made once for the page: making it reads its weights and builds its programs, which
 * is seconds each time, and a panorama is cleaned six views at a time.
 */
let made: Promise<Net> | null = null
const network = () =>
  (made ??= import('oidn-web').then(({ initUNetFromURL }) =>
    initUNetFromURL('/oidn/rt_hdr_alb_nrm.tza', undefined, { hdr: true, aux: true }),
  ))

/**
 * Intel Open Image Denoise (weights Apache-2.0) run by oidn-web (MIT) on the viewer's own GPU.
 * What the surfaces are (albedo) and which way they face (normal) tell it which detail is real, so
 * wood grain and edges stay sharp. Nothing is uploaded. Null where WebGPU is missing. `albedo` and
 * `normal` are used up: they are scaled in place, as a large picture has no memory to spare for copies.
 */
export async function denoise({
  width,
  height,
  color,
  albedo,
  normal,
}: NoisyPicture): Promise<Float32Array | null> {
  if (!('gpu' in navigator)) return null
  let net: Net
  try {
    net = await network()
  } catch (error) {
    made = null
    throw error
  }
  // The library divides these two by 255; floats in, so dark colours keep their steps.
  for (const data of [albedo, normal])
    for (let i = 0; i < data.length; i++) data[i] = data[i]! * 255
  const plain = (data: Float32Array) => ({ width, height, data }) as unknown as ImageData
  // About a minute for a 2048 × 2048 view on a laptop; longer for a larger one.
  const patience = Math.max(60_000, ((width * height) / 4_000_000) * 60_000)
  try {
    return await new Promise<Float32Array>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('denoise timeout')), patience)
      net.tileExecute({
        color: { width, height, data: color },
        albedo: plain(albedo),
        normal: plain(normal),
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
  } catch (error) {
    // Whatever went wrong may be in the network itself: the next picture makes a new one.
    made = null
    net.dispose()
    throw error
  }
}
