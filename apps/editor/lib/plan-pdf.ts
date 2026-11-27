/**
 * Floor plans that come as a PDF: a page drawn into a picture in the browser, which then goes the
 * way every plan picture goes (sized, read, traced). The PDF itself never leaves the page; only the
 * picture of the chosen page is stored, as any other plan picture is.
 *
 * pdf.js is loaded the first time a PDF is opened, never with the editor. Its worker and the
 * files it asks for (fonts a document names but does not carry, decoders for scanned pages) are
 * the app's own, under `public/decoders/pdfjs/`, from the same version of the package.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist'

const PDFJS = '/decoders/pdfjs/'
/** A whole drawing set runs to tens of megabytes; far past that it is not a plan to open here. */
export const MAX_PDF_BYTES = 60 * 1024 * 1024
/** Pages shown to choose from; one further on is asked for by its number. */
export const SHOWN_PAGES = 12
/** The longest side a page is drawn at: the side a plan's print is read at (`plan-image.ts`). */
export const PAGE_SIDE = 2560
/** The longest side of a page shown to choose by. */
export const THUMB_SIDE = 240

/** Why a PDF gives no picture: it asks for a password, it cannot be read, or it is too large. */
export type PdfProblem = 'password' | 'broken' | 'large'

/** A PDF by its first bytes: some programs put a little before the `%PDF-` mark, never much. */
export function looksLikePdf(head: Uint8Array): boolean {
  const mark = [0x25, 0x50, 0x44, 0x46, 0x2d]
  const end = Math.min(head.length, 1024) - mark.length
  for (let i = 0; i <= end; i++) if (mark.every((byte, j) => head[i + j] === byte)) return true
  return false
}

export async function isPdf(file: Blob): Promise<boolean> {
  return looksLikePdf(new Uint8Array(await file.slice(0, 1024).arrayBuffer()))
}

/** What went wrong, as the person can act on it. pdf.js names its errors; anything else is a broken file. */
export function pdfProblem(error: unknown): PdfProblem {
  const name = error && typeof error === 'object' ? (error as { name?: unknown }).name : null
  if (name === 'PasswordException') return 'password'
  if (error instanceof PdfError) return error.problem
  return 'broken'
}

export class PdfError extends Error {
  constructor(readonly problem: PdfProblem) {
    super(`PDF: ${problem}`)
    this.name = 'PdfError'
  }
}

/** How much a page is enlarged so that its longer side is `side` pixels. */
export function pageScale(width: number, height: number, side: number): number {
  const longer = Math.max(width, height)
  return longer > 0 && Number.isFinite(longer) ? side / longer : 1
}

/** The pages offered as pictures: the first ones, in order. */
export function shownPages(count: number, limit = SHOWN_PAGES): number[] {
  const n = Math.max(0, Math.min(Math.floor(count), limit))
  return Array.from({ length: n }, (_, i) => i + 1)
}

/** A page number as typed ("3", " 3 "), or null when it is no page of the document. */
export function typedPage(text: string, count: number): number | null {
  const trimmed = text.trim()
  if (!/^\d{1,5}$/.test(trimmed)) return null
  const page = Number(trimmed)
  return page >= 1 && page <= count ? page : null
}

/** The plan's name: the file's, and which page when there were several to choose from. */
export function pageName(file: string, page: number, count: number): string {
  return count > 1 ? `${file} · ${page}` : file
}

type PdfJs = typeof import('pdfjs-dist')
let library: Promise<PdfJs> | null = null

/** The legacy build: the modern one leaves out what Safari and older browsers do not have yet. */
function pdfjs(): Promise<PdfJs> {
  library ??= import('pdfjs-dist/legacy/build/pdf.mjs').then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.mjs`
    return lib as unknown as PdfJs
  })
  library.catch(() => {
    library = null
  })
  return library
}

export type OpenPdf = {
  pages: number
  /** One page (from 1) as a picture on white, its longer side `side` pixels. */
  draw: (page: number, side: number) => Promise<Blob>
  close: () => void
}

export async function openPdf(file: Blob): Promise<OpenPdf> {
  if (file.size > MAX_PDF_BYTES) throw new PdfError('large')
  const lib = await pdfjs()
  const task = lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: `${PDFJS}cmaps/`,
    standardFontDataUrl: `${PDFJS}standard_fonts/`,
    wasmUrl: `${PDFJS}wasm/`,
    iccUrl: `${PDFJS}iccs/`,
    verbosity: lib.VerbosityLevel.ERRORS,
    enableXfa: false,
  })
  let document: PDFDocumentProxy
  try {
    document = await task.promise
  } catch (error) {
    void task.destroy()
    throw error
  }
  if (document.numPages < 1) {
    void task.destroy()
    throw new PdfError('broken')
  }
  return {
    pages: document.numPages,
    async draw(number, side) {
      const page = await document.getPage(number)
      const natural = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({
        scale: pageScale(natural.width, natural.height, side),
      })
      const canvas = window.document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(viewport.width))
      canvas.height = Math.max(1, Math.round(viewport.height))
      // A page with nothing behind its lines is drawn on paper, as a picture of it would be.
      await page.render({ canvas, viewport, background: '#ffffff' }).promise
      page.cleanup()
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new PdfError('broken'))),
          // Lossless: a plan's thin lines and small print are what is read off it.
          'image/png',
        ),
      )
    },
    close: () => void task.destroy(),
  }
}
