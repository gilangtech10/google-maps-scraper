import { useMutation } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { Confirm } from '@/components/confirm'
import { PageHeader } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { showError, useOptions, useSaveSettings, useStats, useStatus, useStorage } from '@/hooks/queries'
import { useSwitchDemo } from '@/hooks/use-demo'
import { api } from '@/lib/api'
import { num, size } from '@/lib/format'
import { PALETTE_KEYS, PALETTES } from '@/lib/palette'
import { useResolvedTheme } from '@/lib/theme'
import type { Palette, Theme } from '@/lib/types'
import { useLive } from '@/store/live'

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-8 py-4">
      <div><div className="text-sm font-medium">{title}</div>{hint && <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Message({ saved, onSave }: { saved: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(saved)
  return (
    <div className="flex flex-col gap-2 py-4">
      <label htmlFor="message" className="text-sm font-medium">WhatsApp message</label>
      <Textarea id="message" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text !== saved && onSave(text)} />
      <p className="text-sm text-muted-foreground">
        Filled in when you open a chat; nothing is sent until you press send. {'{name}'}, {'{category}'} and {'{city}'} are replaced for each place.
      </p>
    </div>
  )
}

function BackupButtons({ demo, running }: { demo: boolean; running: boolean }) {
  const [asking, setAsking] = useState(false)
  const backup = useMutation({ mutationFn: api.backup, onError: showError('No backup was made') })
  const restore = useMutation({ mutationFn: api.restore, onError: showError('Nothing was restored') })
  const busy = demo || backup.isPending || restore.isPending
  return (
    <div className="flex gap-2">
      <Button variant="outline" disabled={busy} onClick={() => backup.mutate()}>Back up…</Button>
      <Button variant="outline" disabled={busy || running} onClick={() => setAsking(true)}>Restore…</Button>
      <Confirm open={asking} onOpenChange={setAsking} title="Restore a backup?" action="Choose a file"
        description="Everything in the backup is added to your data. Nothing you have now is deleted, and where both have the same place or lead, the newer one is kept. Leads you removed after the backup come back."
        onConfirm={() => restore.mutate()} />
    </div>
  )
}

export function SettingsPage() {
  const status = useStatus().data
  const options = useOptions()
  const stats = useStats()
  const storage = useStorage()
  const save = useSaveSettings()
  const switchDemo = useSwitchDemo()
  const mode = useResolvedTheme()
  const running = useLive((s) => s.runner.job_id !== null)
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
          <Row title="Colours">
            <ToggleGroup type="single" variant="outline" value={settings.palette} aria-label="Colours" onValueChange={(v) => v && save({ palette: v as Palette })}>
              {PALETTE_KEYS.map((k) => {
                const { accent, data } = PALETTES[k][mode]
                return (
                  <ToggleGroupItem key={k} value={k}>
                    <span aria-hidden="true" className="size-3.5 rounded-full border" style={{ background: `linear-gradient(135deg, ${data} 50%, ${accent} 50%)` }} />
                    {PALETTES[k].label}
                  </ToggleGroupItem>
                )
              })}
            </ToggleGroup>
          </Row>
          <Separator />
          <Row title="Scan speed" hint="Changes apply right away, even to a scan in progress.">
            <ToggleGroup type="single" variant="outline" value={settings.speed} aria-label="Scan speed" onValueChange={(v) => v && save({ speed: v })}>
              {options.data?.speeds.map((s) => <ToggleGroupItem key={s.name} value={s.name}>{s.name} ({num(s.rate)}/s)</ToggleGroupItem>)}
            </ToggleGroup>
          </Row>
          <Separator />
          <Message saved={settings.message} onSave={(message) => save({ message })} />
          <Separator />
          <Row title="Street map" hint="Draws streets and names from OpenFreeMap, which sees which area you look at. Without it, maps show region outlines only.">
            <Switch aria-label="Street map" checked={settings.street_map} onCheckedChange={(on) => save({ street_map: on })} />
          </Row>
          <Separator />
          <Row title="Demo mode" hint={running ? 'Stop the running job to switch.'
            : 'Try everything with invented places in a separate database. Your own data stays untouched.'}>
            <Switch aria-label="Demo mode" checked={status.demo} disabled={running || switchDemo.isPending} onCheckedChange={(on) => switchDemo.mutate(on)} />
          </Row>
          <Separator />
          <Row title="Database" hint={stats.data ? `${num(stats.data.places)} places${storage.data ? `, ${size(storage.data.total)}` : ''}. See Storage for what takes up the room.` : undefined}>
            <code className="selectable font-mono text-sm text-muted-foreground">{d.user}@{d.host}:{d.port}/{d.name}</code>
          </Row>
          <Separator />
          <Row title="Backup" hint={status.demo ? 'Switch off demo mode to back up your own data.'
            : running ? 'Stop the running job to restore a backup.' : 'Saves your places, leads, notes and jobs in one file.'}>
            <BackupButtons demo={status.demo} running={running} />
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
