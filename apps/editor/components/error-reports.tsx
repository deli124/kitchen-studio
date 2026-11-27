'use client'

import { installErrorReports } from '@/lib/diag-client'

// Installed as soon as this module runs, before the page's own code has had a chance to fail.
installErrorReports()

/** Mounted once in the root layout, so every page reports what breaks in it, customers' too. */
export function ErrorReports() {
  return null
}
