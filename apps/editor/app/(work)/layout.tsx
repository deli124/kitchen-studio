import { AppHomeLink } from '@/components/app-home-link'
import { AppShell, PascalLogo } from '@/components/app-shell'
import { LangPicker } from '@/components/kitchen/lang'
import { MeMenu } from '@/components/kitchen/me'
import { TrialNotice } from '@/components/kitchen/trial-notice'
import { WorkNav } from '@/components/work/nav'
import { Preload } from '@/components/work/preload'

/** Everything around the editor: what a shop does all day, without loading the 3D editor. */
export default function WorkLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-border/50 border-b bg-sidebar px-4 sm:px-6">
        <AppHomeLink>
          <PascalLogo />
        </AppHomeLink>
        <div className="flex min-w-0 items-center gap-2">
          <LangPicker />
          <MeMenu />
        </div>
      </header>
      <TrialNotice />
      <div className="flex">
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-56 shrink-0 overflow-y-auto border-border/50 border-r p-3 lg:block">
          <WorkNav />
        </aside>
        <main className="min-w-0 flex-1 px-4 pt-6 pb-24 sm:px-6 lg:px-8 lg:pb-10">{children}</main>
      </div>
      <WorkNav phone />
      <Preload />
    </AppShell>
  )
}
