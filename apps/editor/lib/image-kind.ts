/** Looks at the bytes, because a file name or a header can say anything. */
export function imageKind(bytes: Uint8Array): 'jpg' | 'webp' | null {
  if (bytes.byteLength < 100) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  const text = (from: number) => String.fromCharCode(...bytes.subarray(from, from + 4))
  return text(0) === 'RIFF' && text(8) === 'WEBP' ? 'webp' : null
}

export const IMAGE_TYPE = { jpg: 'image/jpeg', webp: 'image/webp' } as const

export function imageResponse(bytes: Uint8Array, kind: keyof typeof IMAGE_TYPE): Response {
  return new Response(bytes as BodyInit, {
    headers: {
      'Content-Type': IMAGE_TYPE[kind],
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      'X-Robots-Tag': 'noindex',
    },
  })
}
