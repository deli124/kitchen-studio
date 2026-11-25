import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { AppHomeLink } from './app-home-link'

/**
 * The dark chrome every page outside the editor shares, so the scenes list,
 * settings and sign-in read as the same product as the editor itself.
 */
export function AppShell({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'dark min-h-screen bg-sidebar font-sans text-foreground [color-scheme:dark]',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function PascalLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold text-base', className)}>
      <PascalMark />
      <span className="hidden sm:inline">Kitchen Studio</span>
    </span>
  )
}

export function PascalMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={cn('h-5 w-5', className)} fill="none" viewBox="0 0 24 24">
      <rect fill="#d9a441" height="3" rx="1" width="20" x="2" y="9" />
      <path d="M4 13h7v8H4zM13 13h7v8h-7zM5 2h6v5H5zM13 2h6v5h-6z" fill="currentColor" />
      <path
        d="M9.4 15.5v3M14.6 15.5v3M8 5.2h1M15 5.2h1"
        stroke="#1c1a17"
        strokeLinecap="round"
        strokeWidth="1.2"
      />
    </svg>
  )
}

export function AppHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 border-border/50 border-b bg-sidebar">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <AppHomeLink>
          <PascalLogo />
        </AppHomeLink>
        <div className="flex min-w-0 items-center gap-1.5 max-sm:[&>a]:px-2.5 max-sm:[&>button]:px-2.5 sm:gap-2">
          {children}
        </div>
      </div>
    </header>
  )
}

/** A centred card for single-purpose pages (sign-in, setup, not found). */
export function AppCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <AppShell className="flex items-center justify-center p-6">
      <div
        className={cn(
          'w-full max-w-sm rounded-2xl border border-border/60 bg-background p-6 shadow-2xl',
          className,
        )}
      >
        <PascalLogo className="h-4" />
        {children}
      </div>
    </AppShell>
  )
}

export const PRIMARY_PILL =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-4 py-1.5 font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/90 disabled:opacity-50'

export const SECONDARY_PILL =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-4 py-1.5 font-medium text-foreground text-sm transition-colors hover:bg-accent disabled:opacity-50'

export const ICON_BUTTON =
  'inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'
