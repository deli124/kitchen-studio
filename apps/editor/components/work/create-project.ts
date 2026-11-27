/** Saves a new project and returns its id. Light on purpose: the first page uses it before the builder loads. */
export async function postProject(name: string, graph: unknown): Promise<string> {
  const response = await fetch('/api/scenes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.trim().slice(0, 200), graph }),
  })
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
  return ((await response.json()) as { id: string }).id
}
