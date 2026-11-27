import { GPU_LOST, type LossInfo } from './gpu-watch'

/**
 * Sends what breaks in this page to the server, so the platform administrator sees it without
 * anybody having to describe it. One report for each distinct error and a handful per page at
 * most: a page that fails in a loop must not send a flood. Only the path is sent, never the query.
 */
const MAX_PER_PAGE = 8
const seen = new Set<string>()
let sent = 0
let installed = false

// Noise every browser makes, and errors from other sites' scripts, which say nothing.
const IGNORED = /^(?:Uncaught )?(?:ResizeObserver loop|Script error\.?$)/

type Kind = 'error' | 'rejection' | 'gpu'

function post(url: string, body: unknown) {
  void fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    // Still sent when the page is being closed by what went wrong.
    keepalive: true,
  }).catch(() => {})
}

export function reportError(kind: Kind, message: string, stack?: string) {
  const text = message.trim()
  if (!text || IGNORED.test(text)) return
  const key = `${kind}:${text.slice(0, 200)}`
  if (seen.has(key) || sent >= MAX_PER_PAGE) return
  seen.add(key)
  sent++
  post('/api/diag/error', {
    kind,
    message: text.slice(0, 2000),
    stack: stack?.slice(0, 4000),
    path: window.location.pathname,
  })
}

export function installErrorReports() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('error', (event) => {
    const error = event.error as unknown
    reportError(
      'error',
      event.message || String(error ?? ''),
      error instanceof Error ? error.stack : `${event.filename}:${event.lineno}:${event.colno}`,
    )
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as unknown
    // A request given up on purpose is not a fault.
    if (reason instanceof DOMException && reason.name === 'AbortError') return
    reportError(
      'rejection',
      reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason),
      reason instanceof Error ? reason.stack : undefined,
    )
  })
  window.addEventListener(GPU_LOST, (event) => {
    const info = (event as CustomEvent<LossInfo | undefined>).detail
    reportError('gpu', `GPU device lost: ${info?.reason ?? '?'} ${info?.message ?? ''}`)
  })
}

/** A step of a design only the browser sees: a CAD plan drawn, a link sent to the customer. */
export function reportStep(step: 'plan' | 'sent') {
  post('/api/diag/step', { step })
}
