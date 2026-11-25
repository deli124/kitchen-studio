import { describe, expect, test } from 'bun:test'
import { AiServerError, aiServer, restyle } from './ai-server'

describe('ai server', () => {
  test('is off unless a real address is set', () => {
    expect(aiServer({})).toBeNull()
    expect(aiServer({ AI_SERVER_URL: 'ftp://x' })).toBeNull()
    expect(aiServer({ AI_SERVER_URL: ' https://gpu.example/ ', AI_SERVER_TOKEN: 't' })).toEqual({
      url: 'https://gpu.example',
      token: 't',
    })
  })

  test('sends picture, prompt and token, returns the picture', async () => {
    let seen: { auth: string | null; prompt: string; bytes: number } | null = null
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        const form = await request.formData()
        seen = {
          auth: request.headers.get('authorization'),
          prompt: String(form.get('prompt')),
          bytes: (form.get('image') as File).size,
        }
        return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } })
      },
    })
    try {
      const out = await restyle(
        { url: `http://localhost:${server.port}`, token: 't' },
        new Uint8Array(7),
        'oak',
      )
      expect([...out]).toEqual([1, 2, 3])
      expect(seen!).toEqual({ auth: 'Bearer t', prompt: 'oak', bytes: 7 })
    } finally {
      server.stop(true)
    }
  })

  test('errors, wrong types and empty answers are refused', async () => {
    for (const answer of [
      new Response('no', { status: 500 }),
      new Response('<html>', { headers: { 'Content-Type': 'text/html' } }),
      new Response(new Uint8Array(0), { headers: { 'Content-Type': 'image/png' } }),
    ]) {
      const fetcher = (async () => answer) as unknown as typeof fetch
      await expect(
        restyle({ url: 'http://x', token: '' }, new Uint8Array(1), 'p', fetcher),
      ).rejects.toBeInstanceOf(AiServerError)
    }
  })
})
