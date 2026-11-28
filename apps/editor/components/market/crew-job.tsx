'use client'

import {
  DEFAULT_TILING,
  floorTilings,
  formatQty,
  type MessageKey,
  plumbingPlan,
  renovation,
  type SiteOptions,
  siteDxf,
  sitePlan,
  takeoff,
  wiringPlan,
} from '@kitchen/quote'
import { SAMPLE_PRICE_BOOK } from '@kitchen/quote/price-book'
import type { SceneGraphLike } from '@kitchen/quote/types'
import { ArrowLeft, Download, Printer } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { download } from '../kitchen/download'
import { LangPicker, useT } from '../kitchen/lang'
import {
  CeilingPlan,
  ElectricLegend,
  ElectricPlan,
  PlumbingLegend,
  PlumbingPlan,
  SizePlan,
  TileLegend,
  TilePlan,
  WiringLegend,
  WiringPlan,
} from '../kitchen/site-drawings'

export type CrewJobData = {
  dealId: string
  projectName: string
  shopName: string
  customerName: string
  graph: SceneGraphLike
  site: SiteOptions
  drawerSystem: Parameters<typeof takeoff>[1]['drawerSystem']
}

function count(job: CrewJobData) {
  const laidOut = sitePlan(
    job.graph,
    takeoff(job.graph, { drawerSystem: job.drawerSystem }),
    job.site,
  )
  return {
    site: laidOut,
    tilings: floorTilings(laidOut, job.site.tile ?? DEFAULT_TILING),
    wiring: wiringPlan(laidOut),
    plumbing: plumbingPlan(laidOut),
    // The sample rates only make the counting run; their prices are never shown.
    works: renovation(laidOut, SAMPLE_PRICE_BOOK.works).filter((line) => line.qty > 0),
  }
}

/**
 * What a crew needs on site for a job it agreed on: the sizes, ceiling, electrics, wiring, water and
 * tiling drawings, and how much of each kind of work there is. Read only, and nothing the shop pays
 * or charges: the quantities are counted here with no price list of the shop's at all.
 */
export function CrewJob({ job, today }: { job: CrewJobData; today: string }) {
  const { lang, t } = useT()
  // Counted in the browser, as the shop's drawings page does: the model code is not for the server.
  const [drawn, setDrawn] = useState<ReturnType<typeof count> | 'failed' | null>(null)
  useEffect(() => {
    try {
      setDrawn(count(job))
    } catch (error) {
      console.error('[crew-job]', error)
      setDrawn('failed')
    }
  }, [job])
  if (drawn === null) return <p className="p-8">{t('loading')}</p>
  if (drawn === 'failed') return <p className="p-8">{t('m_jobFailed')}</p>
  const pages: { title: string; drawing: ReactNode; below?: ReactNode }[] = [
    {
      title: t('sitePlanSizes'),
      drawing: <SizePlan site={drawn.site} title={t('sitePlanSizes')} />,
    },
    {
      title: `${t('siteCeiling')} · ${t('siteLight')}: ${drawn.site.lights}`,
      drawing: <CeilingPlan site={drawn.site} title={t('siteCeiling')} />,
    },
    {
      title: t('siteElectric'),
      drawing: <ElectricPlan site={drawn.site} title={t('siteElectric')} />,
      below: <ElectricLegend site={drawn.site} />,
    },
    ...(drawn.wiring.circuits.length > 0
      ? [
          {
            title: t('siteWiring'),
            drawing: <WiringPlan site={drawn.site} title={t('siteWiring')} wiring={drawn.wiring} />,
            below: <WiringLegend wiring={drawn.wiring} />,
          },
        ]
      : []),
    ...(drawn.plumbing.runs.length > 0
      ? [
          {
            title: t('siteWater'),
            drawing: (
              <PlumbingPlan plumbing={drawn.plumbing} site={drawn.site} title={t('siteWater')} />
            ),
            below: <PlumbingLegend plumbing={drawn.plumbing} />,
          },
        ]
      : []),
    ...(drawn.tilings.length > 0
      ? [
          {
            title: t('siteTiles'),
            drawing: <TilePlan site={drawn.site} tilings={drawn.tilings} title={t('siteTiles')} />,
            below: <TileLegend tilings={drawn.tilings} />,
          },
        ]
      : []),
  ]
  const stamp = (title: string, index: number, of: number) => (
    <footer className="kd-stamp">
      <span>
        <b>{job.shopName || t('appName')}</b>
      </span>
      <span>
        {job.projectName}
        {job.customerName && <> · {job.customerName}</>}
      </span>
      <span>
        <b>{title}</b> · {index + 1}/{of} · {today}
      </span>
      <span className="kd-warn">{t('m_jobNote')}</span>
    </footer>
  )
  return (
    <div className="ks-doc ks-wide" data-testid="crew-job">
      <div className="ks-toolbar">
        <a href="/partner">
          <ArrowLeft size={16} /> {t('m_desk')}
        </a>
        <LangPicker className="ks-light" />
        <button
          data-testid="crew-job-dxf"
          onClick={() =>
            download(
              `job-${job.dealId}-site.dxf`,
              'application/dxf',
              siteDxf(drawn.site, drawn.tilings, drawn.wiring),
            )
          }
          type="button"
        >
          <Download size={16} /> {t('siteCad')}
        </button>
        <button onClick={() => window.print()} type="button">
          <Printer size={16} /> {t('printPdf')}
        </button>
      </div>
      <article className="kd-page" data-testid="crew-job-works">
        <h1 className="kd-title">{t('m_jobWorks')}</h1>
        <table className="kd-works">
          <tbody>
            {drawn.works.map((line) => (
              <tr data-work={line.key} key={line.key}>
                <td>{t(`l_w_${line.key}` as MessageKey)}</td>
                <td className="kd-num">
                  {formatQty(lang, line.qty)} {t(`u_${line.unit}` as MessageKey)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {stamp(t('m_jobWorks'), 0, pages.length + 1)}
      </article>
      {pages.map(({ title, drawing, below }, index) => (
        <article className="kd-page" data-drawing={title} key={title}>
          <div className="kd-area">{drawing}</div>
          {below}
          {stamp(title, index + 1, pages.length + 1)}
        </article>
      ))}
    </div>
  )
}
