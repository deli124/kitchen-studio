'use client'

import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type OpenPdf,
  openPdf,
  PAGE_SIDE,
  type PdfProblem,
  pageName,
  pdfProblem,
  SHOWN_PAGES,
  shownPages,
  THUMB_SIDE,
  typedPage,
} from '@/lib/plan-pdf'
import { useT } from './lang'

const BUTTON =
  'inline-flex min-h-9 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-40'

/**
 * A plan that came as a PDF, as a picture: a document of one page is drawn at once; of several,
 * the person picks the page with the plan, from small pictures of the first ones or by number.
 */
export function PdfPages({
  file,
  onPicture,
  onProblem,
  onClose,
}: {
  file: File
  onPicture: (picture: Blob, name: string) => void
  onProblem: (problem: PdfProblem) => void
  onClose: () => void
}) {
  const { t } = useT()
  const [pdf, setPdf] = useState<OpenPdf | null>(null)
  const [thumbs, setThumbs] = useState<Record<number, string>>({})
  const [drawing, setDrawing] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  // Read where they are current, from callbacks that outlive a render.
  const told = useRef({ onPicture, onProblem })
  told.current = { onPicture, onProblem }

  useEffect(() => {
    let live = true
    let opened: OpenPdf | null = null
    const urls: string[] = []
    const draw = async (document: OpenPdf, page: number) => {
      setDrawing(page)
      const picture = await document.draw(page, PAGE_SIDE)
      if (live) told.current.onPicture(picture, pageName(file.name, page, document.pages))
    }
    ;(async () => {
      try {
        opened = await openPdf(file)
        if (!live) return opened.close()
        if (opened.pages === 1) return await draw(opened, 1)
        setPdf(opened)
        // One small picture after another: the first pages show while the rest are drawn.
        for (const page of shownPages(opened.pages)) {
          const thumb = await opened.draw(page, THUMB_SIDE)
          if (!live) return
          const url = URL.createObjectURL(thumb)
          urls.push(url)
          setThumbs((all) => ({ ...all, [page]: url }))
        }
      } catch (error) {
        console.warn('[plan-pdf]', error)
        if (live) told.current.onProblem(pdfProblem(error))
      }
    })()
    return () => {
      live = false
      opened?.close()
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [file])

  const pick = async (page: number) => {
    if (!pdf || drawing !== null) return
    setDrawing(page)
    try {
      const picture = await pdf.draw(page, PAGE_SIDE)
      onPicture(picture, pageName(file.name, page, pdf.pages))
    } catch (error) {
      console.warn('[plan-pdf]', error)
      onProblem(pdfProblem(error))
    }
  }
  const asked = pdf ? typedPage(typed, pdf.pages) : null

  return createPortal(
    // Keys stay in the dialog, away from the editor underneath.
    <div
      aria-label={t('pf_pickTitle')}
      aria-modal="true"
      className="dark fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-3 text-foreground"
      data-testid="pdf-pages"
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') onClose()
      }}
      role="dialog"
    >
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-background p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{t(pdf ? 'pf_pickTitle' : 'h_fromPlan')}</h2>
          <button aria-label={t('close')} className={BUTTON} onClick={onClose} type="button">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-sm" data-testid="pdf-status" role="status">
          {drawing !== null
            ? t('pf_drawing', { n: drawing })
            : pdf
              ? t('pf_pickHint', { n: pdf.pages })
              : t('pf_opening')}
        </p>
        {pdf && (
          <>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
              {shownPages(pdf.pages).map((page) => (
                <li key={page}>
                  <button
                    className="flex w-full flex-col items-stretch gap-1 rounded-lg border border-border/60 p-1.5 text-left transition-colors hover:border-primary hover:bg-accent disabled:opacity-50"
                    data-pdf-page={page}
                    disabled={drawing !== null}
                    onClick={() => void pick(page)}
                    type="button"
                  >
                    <span className="grid aspect-[3/4] place-items-center overflow-hidden rounded bg-white">
                      {thumbs[page] ? (
                        <img
                          alt={t('pf_page', { n: page })}
                          className="max-h-full max-w-full object-contain"
                          src={thumbs[page]}
                        />
                      ) : (
                        <span className="text-neutral-500 text-xs">…</span>
                      )}
                    </span>
                    <span className="text-center text-xs">{t('pf_page', { n: page })}</span>
                  </button>
                </li>
              ))}
            </ul>
            {pdf.pages > SHOWN_PAGES && (
              <form
                className="flex flex-wrap items-end gap-2 text-sm"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (asked !== null) void pick(asked)
                }}
              >
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">
                    {t('pf_pageNumber', { n: pdf.pages })}
                  </span>
                  <input
                    className="h-9 w-24 rounded-lg border border-border bg-background px-2.5 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid="pdf-page-number"
                    inputMode="numeric"
                    onChange={(event) => setTyped(event.target.value)}
                    value={typed}
                  />
                </label>
                <button
                  className={BUTTON}
                  disabled={asked === null || drawing !== null}
                  type="submit"
                >
                  {t('pf_open')}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
