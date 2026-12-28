import { DatabaseIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { CommandMenu } from '@/components/command-menu'
import { Confirm } from '@/components/confirm'
import { Contours } from '@/components/contours'
import { Logo } from '@/components/logo'
import { Sidebar } from '@/components/sidebar'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { Spinner } from '@/components/ui/spinner'
import { showError, useStatus } from '@/hooks/queries'
import { useEvents } from '@/hooks/use-events'
import { api } from '@/lib/api'
import { setPalette, setTheme } from '@/lib/theme'
import type { Status } from '@/lib/types'
import { DashboardPage } from '@/pages/dashboard'
import { JobsPage } from '@/pages/jobs'
import { LeadsPage } from '@/pages/leads'
import { LivePage } from '@/pages/live'
import { MarketPage } from '@/pages/market'
import { PlacesPage } from '@/pages/places'
import { SchedulesPage } from '@/pages/schedules'
import { ScanPage } from '@/pages/scan'
import { SettingsPage } from '@/pages/settings'
import { StoragePage } from '@/pages/storage'
import { useLive } from '@/store/live'

export function App() {
  useEvents()
  const status = useStatus()
  const { theme, palette } = status.data?.settings ?? {}
  useEffect(() => {
    if (theme) setTheme(theme)
  }, [theme])
  useEffect(() => {
    if (palette) setPalette(palette)
  }, [palette])
  return (
    <>
      {status.data?.phase === 'ready' ? <Shell /> : <Splash status={status.data} />}
      <Toaster position="bottom-right" />
      <CloseDialog />
    </>
  )
}

function Shell() {
  const [searching, setSearching] = useState(false)
  return (
    <div className="flex h-dvh">
      <Sidebar onSearch={() => setSearching(true)} />
      <main className="flex min-w-0 flex-1 flex-col">
        <Routes>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/scan" element={<ScanPage />} />
          <Route path="/live" element={<LivePage />} />
          <Route path="/places" element={<PlacesPage />} />
          <Route path="/leads" element={<LeadsPage />} />
          <Route path="/market" element={<MarketPage />} />
          <Route path="/jobs" element={<JobsPage />} />
          <Route path="/schedules" element={<SchedulesPage />} />
          <Route path="/storage" element={<StoragePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </main>
      <CommandMenu open={searching} onOpenChange={setSearching} />
    </div>
  )
}

function Splash({ status }: { status?: Status }) {
  const failed = status?.phase === 'db_error'
  return (
    <div className="relative flex h-dvh items-center justify-center overflow-hidden">
      <Contours seed={4} page />
      <div className="relative flex max-w-lg flex-col items-center gap-4 rounded-xl border bg-card p-8 text-center">
        <Logo className="size-12" />
        {failed ? (
          <>
            <h1 className="flex items-center gap-2 text-lg font-semibold"><DatabaseIcon className="size-5" />Can’t reach the database</h1>
            <p className="text-sm text-muted-foreground">
              {status.database.env_file ? (
                <>
                  Make sure PostgreSQL is running, then check the connection details in{' '}
                  <code className="selectable font-mono text-xs break-all text-foreground">{status.database.env_file}</code>
                </>
              ) : 'The database that comes with the app did not start. Your data is still there. Try again, or restart the computer.'}
            </p>
            <pre className="selectable max-h-32 w-full overflow-auto rounded-md bg-muted p-3 text-left font-mono text-xs whitespace-pre-wrap">
              {status.error}
            </pre>
            <Button onClick={() => void api.connect().catch(showError('Could not connect'))}>Try again</Button>
          </>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />{status?.demo ? 'Preparing demo data…' : 'Opening your database…'}</p>
        )}
      </div>
    </div>
  )
}

function CloseDialog() {
  const open = useLive((s) => s.closing)
  const setClosing = useLive((s) => s.setClosing)
  return (
    <Confirm open={open} onOpenChange={setClosing} title="Stop the scan and close?"
      description="A job is still running. Everything collected so far is saved, and you can resume it from Jobs next time."
      action="Stop and close" cancel="Keep running" onConfirm={() => void api.quit().catch(showError('Could not close the app'))} />
  )
}
