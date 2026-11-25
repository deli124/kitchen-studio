/**
 * Client for the optional GPU server in `gpu-server/`. The browser never sees
 * its address or token: it talks to this app, and this app talks to the GPU.
 */
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024

export type AiServer = { url: string; token: string }

export function aiServer(env: Record<string, string | undefined> = process.env): AiServer | null {
  const url = env.AI_SERVER_URL?.trim().replace(/\/+$/, '')
  if (!url || !/^https?:\/\//.test(url)) return null
  return { url, token: env.AI_SERVER_TOKEN?.trim() ?? '' }
}

export class AiServerError extends Error {
  constructor(readonly status: number) {
    super(`AI server answered ${status}`)
  }
}

/** Sends a PNG and a prompt, returns a PNG. */
export async function restyle(
  server: AiServer,
  image: Uint8Array,
  prompt: string,
  fetcher: typeof fetch = fetch,
): Promise<Uint8Array> {
  const form = new FormData()
  form.set('image', new Blob([image as BlobPart], { type: 'image/png' }), 'render.png')
  form.set('prompt', prompt)
  const response = await fetcher(`${server.url}/restyle`, {
    method: 'POST',
    body: form,
    headers: server.token ? { Authorization: `Bearer ${server.token}` } : {},
    redirect: 'error',
    signal: AbortSignal.timeout(180_000),
  })
  if (!response.ok) throw new AiServerError(response.status)
  if (response.headers.get('content-type')?.split(';')[0] !== 'image/png')
    throw new AiServerError(502)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES * 2) throw new AiServerError(502)
  return bytes
}

/** Sends a photo of one thing, returns it as a GLB model. Slow: a minute or more on a good card. */
export async function to3d(
  server: AiServer,
  image: Uint8Array,
  fetcher: typeof fetch = fetch,
): Promise<Uint8Array> {
  const form = new FormData()
  form.set('image', new Blob([image as BlobPart]), 'product')
  const response = await fetcher(`${server.url}/to-3d`, {
    method: 'POST',
    body: form,
    headers: server.token ? { Authorization: `Bearer ${server.token}` } : {},
    redirect: 'error',
    signal: AbortSignal.timeout(280_000),
  })
  if (!response.ok) throw new AiServerError(response.status)
  const bytes = new Uint8Array(await response.arrayBuffer())
  // "glTF", version 2: nothing else is kept as a model.
  const glb = bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46
  if (!glb || bytes.byteLength > 24 * 1024 * 1024) throw new AiServerError(502)
  return bytes
}
