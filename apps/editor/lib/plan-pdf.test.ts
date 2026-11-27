import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  looksLikePdf,
  PdfError,
  pageName,
  pageScale,
  pdfProblem,
  SHOWN_PAGES,
  shownPages,
  typedPage,
} from './plan-pdf'

const bytes = (text: string) => new TextEncoder().encode(text)

describe('a PDF by its bytes', () => {
  test('the mark at the start, or a little after it', () => {
    expect(looksLikePdf(bytes('%PDF-1.7\n%âãÏÓ'))).toBe(true)
    expect(looksLikePdf(bytes('\r\nï%PDF-1.4'))).toBe(true)
  })
  test('pictures, nothing, or a mark too far in are not', () => {
    expect(looksLikePdf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      false,
    )
    expect(looksLikePdf(new Uint8Array())).toBe(false)
    expect(looksLikePdf(bytes(`${' '.repeat(1100)}%PDF-1.7`))).toBe(false)
    expect(looksLikePdf(bytes('%PDF'))).toBe(false)
  })
})

describe('why a PDF gives no picture', () => {
  test('a password is asked for', () => {
    expect(pdfProblem({ name: 'PasswordException', code: 1 })).toBe('password')
  })
  test('too large, as said', () => {
    expect(pdfProblem(new PdfError('large'))).toBe('large')
  })
  test('anything else is a file that cannot be read', () => {
    expect(pdfProblem({ name: 'InvalidPDFException' })).toBe('broken')
    expect(pdfProblem(new Error('Invalid PDF structure.'))).toBe('broken')
    expect(pdfProblem(null)).toBe('broken')
    expect(pdfProblem('no')).toBe('broken')
  })
})

describe('choosing the page', () => {
  test('the first pages are shown, at most a dozen', () => {
    expect(shownPages(1)).toEqual([1])
    expect(shownPages(3)).toEqual([1, 2, 3])
    expect(shownPages(40)).toHaveLength(SHOWN_PAGES)
    expect(shownPages(40).at(-1)).toBe(SHOWN_PAGES)
    expect(shownPages(0)).toEqual([])
  })
  test('a typed number is a page of the document, or nothing', () => {
    expect(typedPage(' 3 ', 5)).toBe(3)
    expect(typedPage('5', 5)).toBe(5)
    for (const text of ['0', '6', '2.5', '-1', 'abc', '', '1e2'])
      expect(typedPage(text, 5)).toBeNull()
  })
  test('a page is drawn with its longer side as asked, either way up', () => {
    expect(pageScale(595, 842, 2560) * 842).toBeCloseTo(2560)
    expect(pageScale(842, 595, 2560) * 842).toBeCloseTo(2560)
    expect(pageScale(0, 0, 2560)).toBe(1)
  })
  test('the plan is named after the file, and the page when there were several', () => {
    expect(pageName('plan.pdf', 2, 3)).toBe('plan.pdf · 2')
    expect(pageName('plan.pdf', 1, 1)).toBe('plan.pdf')
  })
})

test('every file pdf.js is served from is the installed package’s own, byte for byte', () => {
  // Updating pdfjs-dist means copying these again: the worker must be the library's own version.
  const served = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'decoders', 'pdfjs')
  const pkg = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
  const from = (path: string) =>
    path === 'pdf.worker.min.mjs' ? join(pkg, 'legacy', 'build', path) : join(pkg, path)
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) =>
      statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)],
    )
  const all = files(served).map((file) => relative(served, file))
  expect(all).toContain('pdf.worker.min.mjs')
  expect(all).toContain('LICENSE')
  expect(all.filter((file) => file.startsWith('wasm/')).length).toBeGreaterThan(0)
  for (const file of all)
    expect(readFileSync(join(served, file)).equals(readFileSync(from(file)))).toBe(true)
})
