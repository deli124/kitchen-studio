// Talks to the local AOCI index server (`aoci mcp`) from a shell: one tool call per run.
// For a session that started without the server loaded; a session started in this folder gets the
// same tools directly from .mcp.json.
//
//   node scripts/aoci-call.mjs list                              the tools and what they take
//   node scripts/aoci-call.mjs aoci_maintain "" out.json         what the index still needs
//   node scripts/aoci-call.mjs aoci_update_entry args.json out.json
//
// After changing code: aoci_maintain names the files whose lines are missing or stale and gives a
// `code_plan.batch_id`; write one line per file and send them all back in one aoci_update_entry as
// { code_batch_id, entries: [{ path, new_entry }] }. Repeat until `remaining` is 0.
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [tool, argsFile, outFile] = process.argv.slice(2)
const child = spawn(`${REPO}/.tools/aoci/aoci`, ['--repo', REPO, 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'] })
let buffer = ''
const waiting = new Map()
child.stdout.on('data', (chunk) => {
  buffer += chunk
  let at
  while ((at = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, at).trim()
    buffer = buffer.slice(at + 1)
    if (!line) continue
    const message = JSON.parse(line)
    if (message.id !== undefined && waiting.has(message.id)) waiting.get(message.id)(message)
  }
})
let stderr = ''
child.stderr.on('data', (chunk) => (stderr += chunk))
let next = 1
const request = (method, params) =>
  new Promise((resolve) => {
    const id = next++
    waiting.set(id, resolve)
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
const hello = await request('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'claude-code', version: '1.0' },
})
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
let output
if (tool === 'list') {
  const listed = await request('tools/list', {})
  output = JSON.stringify({ server: hello.result?.serverInfo, tools: listed.result?.tools }, null, 1)
} else {
  const args = argsFile ? JSON.parse(readFileSync(argsFile, 'utf8')) : {}
  const answer = await request('tools/call', { name: tool, arguments: args })
  if (answer.error) output = `ERROR ${JSON.stringify(answer.error)}`
  else {
    const content = answer.result?.content ?? []
    output = content.map((part) => (part.type === 'text' ? part.text : JSON.stringify(part))).join('\n')
    if (answer.result?.isError) output = `TOOL ERROR\n${output}`
    if (answer.result?.structuredContent && !output) output = JSON.stringify(answer.result.structuredContent)
  }
}
if (outFile) {
  writeFileSync(outFile, output)
  console.log(`${output.length} bytes -> ${outFile}`)
} else console.log(output)
child.stdin.end()
child.kill()
