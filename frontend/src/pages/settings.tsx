import type { ReactNode } from 'react'
import { PageHeader } from '@/components/page'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useOptions, useSaveSettings, useStats, useStatus } from '@/hooks/queries'
import { num } from '@/lib/format'
import type { Theme } from '@/lib/types'

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-8 py-4">
      <div><div className="text-sm font-medium">{title}</div>{hint && <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

export function SettingsPage() {
  const status = useStatus().data
  const options = useOptions()
  const stats = useStats()
  const save = useSaveSettings()
  if (!status) return null
  const { settings, database: d } = status
  return (
    <>
      <PageHeader title="Settings" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-5 py-4">
          <Row title="Theme">
            <ToggleGroup type="single" variant="outline" value={settings.theme} aria-label="Theme" onValueChange={(v) => v && save({ theme: v as Theme })}>
              <ToggleGroupItem value="light">Light</ToggleGroupItem>
              <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
              <ToggleGroupItem value="system">Match Windows</ToggleGroupItem>
            </ToggleGroup>
          </Row>
          <Separator />
          <Row title="Scan speed" hint="Changes apply right away, even to a scan in progress.">
            <ToggleGroup type="single" variant="outline" value={settings.speed} aria-label="Scan speed" onValueChange={(v) => v && save({ speed: v })}>
              {options.data?.speeds.map((s) => <ToggleGroupItem key={s.name} value={s.name}>{s.name} ({num(s.rate)}/s)</ToggleGroupItem>)}
            </ToggleGroup>
          </Row>
          <Separator />
          <Row title="Database" hint={stats.data ? `${num(stats.data.places)} places stored on this computer` : undefined}>
            <code className="selectable font-mono text-sm text-muted-foreground">{d.user}@{d.host}:{d.port}/{d.name}</code>
          </Row>
          <Separator />
          <Row title="About" hint="An independent project, not affiliated with or endorsed by Google.">
            <span className="text-sm text-muted-foreground">Version {status.version}</span>
          </Row>
        </div>
      </div>
    </>
  )
}
