import type { Metadata, Viewport } from 'next'

// Installable "Calendar" app: its own manifest (start_url /cal) and home-screen title, so on iPhone / Mac
// "Add to Home Screen" / "Add to Dock" creates a separate Calendar icon that opens straight to this page.
export const metadata: Metadata = {
  title: 'Calendar',
  manifest: '/cal.webmanifest',
  appleWebApp: { capable: true, title: 'Calendar', statusBarStyle: 'black-translucent' },
}
export const viewport: Viewport = { themeColor: '#0a0a0f', width: 'device-width', initialScale: 1, viewportFit: 'cover' }

export default function CalLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
