'use client'

import type { MessageKey } from '@kitchen/quote/messages'
import type { PriceBook } from '@kitchen/quote/price-book'
import { importPrices, type PriceImport, priceRows } from '@kitchen/quote/price-sheet'
import { readXlsx } from '@kitchen/quote/xlsx-read'
import { FileDown, FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import { downloadExcel } from './excel'
import { useT } from './lang'

const MAX_FILE = 5 * 1024 * 1024
const SINGLE_LABELS: Record<string, MessageKey> = {
  backSheetPrice: 'backSheet',
  edgeThinPerM: 'edgePerM',
  glassDoorPerM2: 'l_glassDoor',
  plinthPerM: 'l_plinth',
  cuttingPerSheet: 'cuttingPerSheet',
  assemblyPerModule: 'assemblyPerModule',
  installPercent: 'installPercent',
  delivery: 'delivery',
  margin: 'margin',
}

/** The price list as an Excel file, out and back in. Nothing changes until the form is saved. */
export function PriceExcel({
  book,
  onApply,
}: {
  book: PriceBook
  onApply: (book: PriceBook) => void
}) {
  const { lang, t } = useT()
  const file = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<PriceImport | null>(null)
  const [failed, setFailed] = useState(false)
  // Builders' work comes as `w_<key>`, so its rows read `l_w_<key>` like the price form's.
  const label = (key: string) => t(SINGLE_LABELS[key] ?? (`l_${key}` as MessageKey))

  const save = async () => {
    const head = (value: string) => ({ value, type: String, fontWeight: 'bold' as const })
    const rows = priceRows(book, label, lang)
    await downloadExcel('prices.xlsx', [
      {
        sheet: t('prices').slice(0, 30),
        columns: [{ width: 26 }, { width: 38 }, { width: 10 }, { width: 14 }, { width: 28 }],
        data: [
          [t('xl_code'), t('item'), t('unit'), t('xl_price'), t('brand')].map(head),
          ...rows.map((row) => [
            { value: row.code, type: String },
            { value: row.name, type: String },
            { value: t(`u_${row.unit}` as MessageKey), type: String },
            { value: row.price, type: Number },
            { value: row.brand, type: String },
          ]),
        ],
      },
    ])
  }
  const load = async (picked: File) => {
    setResult(null)
    setFailed(false)
    try {
      if (picked.size > MAX_FILE) throw new Error('too_big')
      setResult(
        importPrices(book, await readXlsx(new Uint8Array(await picked.arrayBuffer())), lang),
      )
    } catch (error) {
      console.error('[prices]', error)
      setFailed(true)
    }
  }
  return (
    <section className="mb-6 rounded-2xl border border-border/60 bg-background p-5">
      <h2 className="mb-1 font-medium">{t('xl_title')}</h2>
      <p className="mb-1 text-muted-foreground text-sm">{t('xl_hint')}</p>
      <p className="mb-4 text-muted-foreground text-sm" data-testid="price-excel-works">
        {t('c3_xlWorks')}
      </p>
      <input
        accept=".xlsx"
        className="hidden"
        data-testid="price-file"
        onChange={(event) => {
          const picked = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (picked) void load(picked)
        }}
        ref={file}
        type="file"
      />
      <div className="flex flex-wrap gap-2">
        <button className={SECONDARY_PILL} onClick={() => void save()} type="button">
          <FileDown className="h-4 w-4" /> {t('xl_download')}
        </button>
        <button className={SECONDARY_PILL} onClick={() => file.current?.click()} type="button">
          <FileUp className="h-4 w-4" /> {t('xl_upload')}
        </button>
      </div>
      {failed && (
        <p className="mt-3 text-destructive text-sm" role="alert">
          {t('xl_unreadable')}
        </p>
      )}
      {result && (
        <div className="mt-4 flex flex-col gap-3 text-sm" data-testid="price-import">
          {result.problems.length > 0 && (
            <ul className="rounded-lg bg-amber-500/10 px-3 py-2 text-amber-300 text-xs">
              {result.problems.slice(0, 8).map((problem) => (
                <li key={`${problem.row}-${problem.text}`}>
                  {problem.text === 'head'
                    ? t('xl_noHead')
                    : t('xl_badRow', { n: problem.row, text: problem.text })}
                </li>
              ))}
              {result.problems.length > 8 && <li>…</li>}
            </ul>
          )}
          {result.changes.length === 0 ? (
            <p>{t('xl_nothing')}</p>
          ) : (
            <>
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <tbody>
                    {result.changes.map((change, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: one name may change twice
                      <tr className="border-border/50 border-b" key={i}>
                        <td className="py-1 pr-3">{change.name}</td>
                        <td className="py-1 pr-3 text-muted-foreground">{change.before || '—'}</td>
                        <td className="py-1">{change.after || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                className={`${PRIMARY_PILL} w-fit`}
                onClick={() => {
                  onApply(result.book)
                  setResult(null)
                }}
                type="button"
              >
                {t('xl_apply', { n: result.changes.length })}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  )
}
