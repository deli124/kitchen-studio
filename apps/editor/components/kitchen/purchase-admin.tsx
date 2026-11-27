import { formatMoney, type Lang, type MessageKey, translate } from '@kitchen/quote/messages'
import { purchaseTotalsAll } from '@/lib/purchase-store'

const HEAD = 'border-border/60 border-b px-2 py-1.5 font-normal text-muted-foreground text-xs'
const CELL = 'border-border/30 border-b px-2 py-1.5 align-top'

/**
 * How much went to each supplier each month, over every shop: what a commission would one day be
 * reckoned from. Read on the server; no shop's customers or designs are in it.
 */
export async function PurchaseAdmin({ lang }: { lang: Lang }) {
  const t = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(lang, key, values)
  const rows = await purchaseTotalsAll()
  return (
    <section className="mt-8 flex flex-col gap-2" data-testid="purchase-totals">
      <h2 className="font-semibold text-base">{t('po_adminTitle')}</h2>
      <p className="text-muted-foreground text-xs">{t('po_adminHint')}</p>
      <div className="overflow-x-auto rounded-xl border border-border/60 bg-background p-2">
        {rows.length === 0 ? (
          <p className="p-2 text-muted-foreground text-sm">{t('po_adminNone')}</p>
        ) : (
          <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
            <thead>
              <tr>
                <th className={HEAD}>{t('po_colMonth')}</th>
                <th className={HEAD}>{t('po_supplier')}</th>
                <th className={`${HEAD} text-right`}>{t('po_colOrders')}</th>
                <th className={`${HEAD} text-right`}>{t('po_colShops')}</th>
                <th className={`${HEAD} text-right`}>{t('po_colAmount')}</th>
                <th className={`${HEAD} text-right`}>{t('po_colCancelled')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.month}|${row.supplier}|${row.currency}`}>
                  <td className={`${CELL} whitespace-nowrap tabular-nums`}>{row.month}</td>
                  <td className={CELL}>{row.supplier ? row.name : t('po_unlisted')}</td>
                  <td className={`${CELL} text-right tabular-nums`}>{row.orders}</td>
                  <td className={`${CELL} text-right tabular-nums`}>{row.shops}</td>
                  <td className={`${CELL} whitespace-nowrap text-right tabular-nums`}>
                    {formatMoney(lang, row.total, row.currency)}
                  </td>
                  <td
                    className={`${CELL} whitespace-nowrap text-right tabular-nums ${row.cancelled === 0 ? 'text-muted-foreground/50' : 'text-destructive'}`}
                    data-testid="po-cancelled-amount"
                    data-value={row.cancelled}
                  >
                    {row.cancelledOrders > 0
                      ? `${formatMoney(lang, row.cancelled, row.currency)} (${row.cancelledOrders})`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
